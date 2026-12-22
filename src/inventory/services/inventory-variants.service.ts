import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityAlreadyExistsException,
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { CreateInventoryVariantInputDto } from '../dto/create-inventory-product.dto';
import { UpdateInventoryVariantDto } from '../dto/update-inventory-variant.dto';
import { InventoryMovementType } from '../entities/inventory-movement.entity';
import { InventoryProduct } from '../entities/inventory-product.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import {
  buildAutoVariantSku,
  convertBoxToMinimumUnit,
} from '../helpers/inventory-conversion.helper';
import {
  resolveConcentrationLabel,
  roundMoney,
  roundQuantity,
} from '../helpers/inventory-domain.helper';
import { resolveBolivaresCost } from '../helpers/inventory-bolivares.helper';
import {
  applyVariantPricingUpdateInTx,
  resolveEffectiveExchangeRateInTx,
} from '../helpers/inventory-bolivares-tx.helper';
import {
  buildInitialBatchEntryDtos,
  buildNewVariantPayload,
} from '../helpers/inventory-payload.helper';
import { validateVariantUsageConfig } from '../helpers/inventory-usage.helper';
import { InventoryStockService } from './inventory-stock.service';

@Injectable()
export class InventoryVariantsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(InventoryProductVariant)
    private readonly variantRepo: Repository<InventoryProductVariant>,
    private readonly stockService: InventoryStockService,
  ) {}

  @Transactional()
  async addVariant(
    productId: string,
    dto: CreateInventoryVariantInputDto,
    userId?: string,
  ): Promise<InventoryProductVariant> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const product = await em.getRepository(InventoryProduct).findOne({ where: { id: productId } });
    if (!product) {
      throw new EntityNotFoundException('InventoryProduct', productId);
    }

    if (dto.sku) {
      await this.assertUniqueSkus(em, [dto.sku]);
    }
    const saved = await this.createVariantInternal(em, productId, dto, userId, product.code);
    const hydrated = await em.getRepository(InventoryProductVariant).findOne({
      where: { id: saved.id },
      relations: { batches: true },
    });
    return hydrated ?? saved;
  }

  async updateVariant(
    variantId: string,
    dto: UpdateInventoryVariantDto,
  ): Promise<InventoryProductVariant> {
    const variant = await this.variantRepo.findOne({ where: { id: variantId } });
    if (!variant) {
      throw new EntityNotFoundException('InventoryProductVariant', variantId);
    }

    if (dto.sku !== undefined && dto.sku !== variant.sku) {
      const existing = await this.variantRepo.findOne({ where: { sku: dto.sku } });
      if (existing) {
        throw new EntityAlreadyExistsException('InventoryProductVariant', dto.sku);
      }
      variant.sku = dto.sku;
    }

    await this.applyVariantUpdates(variant, dto);
    return this.variantRepo.save(variant);
  }

  async removeVariant(variantId: string): Promise<void> {
    const variant = await this.variantRepo.findOne({ where: { id: variantId } });
    if (!variant) {
      throw new EntityNotFoundException('InventoryProductVariant', variantId);
    }
    if (Number(variant.currentStock) > 0) {
      throw new InvalidDomainOperationException(
        `No se puede eliminar la variante "${variant.sku}" porque posee stock disponible (${variant.currentStock}).`,
      );
    }
    await this.variantRepo.softRemove(variant);
  }

  async assertUniqueSkus(em: EntityManager, skus: string[]): Promise<void> {
    if (skus.length === 0) return;
    const seen = new Set<string>();
    for (const sku of skus) {
      if (seen.has(sku)) {
        throw new InvalidDomainOperationException(`SKU duplicado en la solicitud: "${sku}".`);
      }
      seen.add(sku);
    }
    const existing = await em.getRepository(InventoryProductVariant).find({
      where: { sku: In(skus) },
    });
    if (existing.length > 0) {
      throw new EntityAlreadyExistsException('InventoryProductVariant', existing[0].sku);
    }
  }

  async createVariantInternal(
    em: EntityManager,
    productId: string,
    dto: CreateInventoryVariantInputDto,
    userId?: string,
    productCode?: string,
    sequenceNumber?: number,
  ): Promise<InventoryProductVariant> {
    const variantRepository = em.getRepository(InventoryProductVariant);
    const resolvedConc = resolveConcentrationLabel(dto.concentration, dto.ingredientConcentrations);
    const sku = await this.resolveSku(
      variantRepository,
      dto.sku,
      productId,
      productCode,
      sequenceNumber,
      resolvedConc ?? dto.sizeOrGauge,
    );

    const unitsPerBox = Math.max(1, Math.trunc(dto.unitsPerBox ?? 1));
    const rawUnitCost = convertBoxToMinimumUnit({
      unitsPerBox,
      costPerBox: dto.boxCost,
      directUnitCost: dto.unitCost ?? 0,
    }).unitCost;
    const exchangeRate = await resolveEffectiveExchangeRateInTx(em, dto.exchangeRate);
    const resolvedCost = resolveBolivaresCost({
      unitCostUsd: rawUnitCost,
      unitCostBs: dto.unitCostBs,
      exchangeRate,
    });
    const resolvedSalePriceBs =
      dto.salePriceBs !== undefined
        ? dto.salePriceBs
        : dto.salePrice !== undefined && dto.salePrice !== null && resolvedCost.exchangeRate
          ? roundMoney(dto.salePrice * resolvedCost.exchangeRate)
          : null;
    const usageConfig = validateVariantUsageConfig({
      isMeasurable: dto.isMeasurable,
      contentPerUnit: dto.contentPerUnit,
      usageUnit: dto.usageUnit,
      defaultUsageQuantity: dto.defaultUsageQuantity,
    });

    const payload = buildNewVariantPayload(
      productId,
      sku,
      dto,
      resolvedConc,
      unitsPerBox,
      resolvedCost.unitCostUsd,
      usageConfig,
      resolvedCost.unitCostBs,
      resolvedSalePriceBs,
    );
    const saved = await variantRepository.save(variantRepository.create(payload));

    const batchEntries = buildInitialBatchEntryDtos(
      saved.id,
      dto,
      unitsPerBox,
      resolvedCost.unitCostUsd,
    );
    for (const batchEntryDto of batchEntries) {
      await this.stockService.registerBatchEntry(
        batchEntryDto,
        userId,
        InventoryMovementType.ENTRY_INITIAL,
      );
    }

    return saved;
  }

  private async applyVariantUpdates(
    variant: InventoryProductVariant,
    dto: UpdateInventoryVariantDto,
  ): Promise<void> {
    if (dto.alternativeCode !== undefined) variant.alternativeCode = dto.alternativeCode;
    if (dto.barcode !== undefined) variant.barcode = dto.barcode;
    if (dto.sanitaryRegistry !== undefined) variant.sanitaryRegistry = dto.sanitaryRegistry;
    if (dto.ingredientConcentrations !== undefined) {
      variant.ingredientConcentrations = dto.ingredientConcentrations;
    }
    if (dto.concentration !== undefined || dto.ingredientConcentrations !== undefined) {
      variant.concentration = resolveConcentrationLabel(
        dto.concentration ?? (dto.ingredientConcentrations ? null : variant.concentration),
        variant.ingredientConcentrations,
      );
    }
    if (dto.presentation !== undefined) variant.presentation = dto.presentation;
    if (dto.administrationRoute !== undefined) {
      variant.administrationRoute = dto.administrationRoute;
    }
    if (dto.sizeOrGauge !== undefined) variant.sizeOrGauge = dto.sizeOrGauge;
    if (dto.unitOfMeasure !== undefined) variant.unitOfMeasure = dto.unitOfMeasure;
    if (dto.unitsPerBox !== undefined) {
      variant.unitsPerBox = Math.max(1, Math.trunc(dto.unitsPerBox));
    }
    if (dto.storageLocation !== undefined) variant.storageLocation = dto.storageLocation;
    await applyVariantPricingUpdateInTx(this.variantRepo.manager, variant, dto);
    if (dto.minStock !== undefined) variant.minStock = roundQuantity(dto.minStock);
    if (dto.maxStock !== undefined) {
      variant.maxStock = dto.maxStock === null ? null : roundQuantity(dto.maxStock);
    }
    if (
      dto.isMeasurable !== undefined ||
      dto.contentPerUnit !== undefined ||
      dto.usageUnit !== undefined ||
      dto.defaultUsageQuantity !== undefined
    ) {
      const normalizedUsage = validateVariantUsageConfig({
        isMeasurable: dto.isMeasurable ?? variant.isMeasurable,
        contentPerUnit:
          dto.contentPerUnit !== undefined ? dto.contentPerUnit : variant.contentPerUnit,
        usageUnit: dto.usageUnit !== undefined ? dto.usageUnit : variant.usageUnit,
        defaultUsageQuantity:
          dto.defaultUsageQuantity !== undefined
            ? dto.defaultUsageQuantity
            : variant.defaultUsageQuantity,
      });
      variant.isMeasurable = normalizedUsage.isMeasurable;
      variant.contentPerUnit = normalizedUsage.contentPerUnit;
      variant.usageUnit = normalizedUsage.usageUnit;
      variant.defaultUsageQuantity = normalizedUsage.defaultUsageQuantity;
    }
    if (dto.isActive !== undefined) variant.isActive = dto.isActive;
  }

  private async resolveSku(
    variantRepo: Repository<InventoryProductVariant>,
    explicitSku: string | undefined,
    productId: string,
    productCode?: string,
    sequenceNumber?: number,
    specLabel?: string | null,
  ): Promise<string> {
    if (explicitSku) return explicitSku;

    const baseCode = productCode ?? 'ITEM';
    let seq = sequenceNumber ?? (await variantRepo.count({ where: { productId } })) + 1;
    let candidate = buildAutoVariantSku(baseCode, seq, specLabel);

    while (await variantRepo.findOne({ where: { sku: candidate } })) {
      seq += 1;
      candidate = buildAutoVariantSku(baseCode, seq, specLabel);
    }
    return candidate;
  }
}
