import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityAlreadyExistsException,
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { CreateInventoryProductDto } from '../dto/create-inventory-product.dto';
import { QueryInventoryDto } from '../dto/query-inventory.dto';
import { UpdateInventoryProductDto } from '../dto/update-inventory-product.dto';
import { InventoryCategory } from '../entities/inventory-category.entity';
import { InventoryProduct, InventoryProductType } from '../entities/inventory-product.entity';
import { InventoryProductVariant } from '../entities/inventory-product-variant.entity';
import { InventoryWarehouse } from '../entities/inventory-warehouse.entity';
import { allocateSequentialCode } from '../helpers/inventory-code-generator.helper';
import {
  buildNormalizedIngredientsKey,
  sanitizeActiveIngredients,
} from '../helpers/inventory-domain.helper';
import {
  getVariantStockAlert,
  matchesProductSearch,
  matchesProductStockFilter,
} from '../helpers/inventory-search.helper';
import {
  computeVariantStockInWarehouse,
  computeWarehouseStockBreakdown,
} from '../helpers/inventory-warehouse-stock.helper';
import { InventoryVariantsService } from './inventory-variants.service';

@Injectable()
export class InventoryProductsService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(InventoryProduct)
    private readonly productRepo: Repository<InventoryProduct>,
    @InjectRepository(InventoryProductVariant)
    private readonly variantRepo: Repository<InventoryProductVariant>,
    @InjectRepository(InventoryCategory)
    private readonly categoryRepo: Repository<InventoryCategory>,
    private readonly variantsService: InventoryVariantsService,
  ) {}

  async findAllProducts(query: QueryInventoryDto): Promise<InventoryProduct[]> {
    const warehouseRepo = this.dataSource.getRepository(InventoryWarehouse);
    const warehouses =
      typeof warehouseRepo?.find === 'function'
        ? await warehouseRepo.find({
            where: { isActive: true },
            order: { isDefault: 'DESC', name: 'ASC' },
          })
        : [];
    const products = await this.productRepo.find({
      where: {
        ...(query.productType ? { productType: query.productType } : {}),
        ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      },
      relations: { category: true, variants: { batches: { warehouse: true } } },
      order: { name: 'ASC' },
    });

    for (const product of products) {
      for (const variant of product.variants ?? []) {
        variant.warehouseStocks = computeWarehouseStockBreakdown(variant.batches ?? [], warehouses);
        if (query.warehouseId) {
          variant.warehouseStock = computeVariantStockInWarehouse(
            variant.batches ?? [],
            query.warehouseId,
          );
        }
      }
    }

    return products.filter((p) => {
      if (!matchesProductSearch(p, query.search)) return false;
      if (!query.warehouseId) {
        return matchesProductStockFilter(p, query.stockStatus);
      }
      if (!query.stockStatus || query.stockStatus === 'ALL') return true;
      return (p.variants ?? []).some(
        (v) =>
          v.isActive &&
          getVariantStockAlert(v.warehouseStock ?? 0, v.minStock) === query.stockStatus,
      );
    });
  }

  async findOneProduct(id: string): Promise<InventoryProduct> {
    const product = await this.productRepo.findOne({
      where: { id },
      relations: { category: true, variants: { batches: { warehouse: true } } },
    });
    if (!product) {
      throw new EntityNotFoundException('InventoryProduct', id);
    }
    return product;
  }

  @Transactional()
  async createProduct(dto: CreateInventoryProductDto, userId?: string): Promise<InventoryProduct> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    await this.assertCategoryExists(em, dto.categoryId);

    const productRepository = em.getRepository(InventoryProduct);
    const resolvedCode = await this.resolveProductCode(em, productRepository, dto);
    const explicitSkus = dto.variants
      .map((v) => v.sku)
      .filter((sku): sku is string => Boolean(sku));
    await this.variantsService.assertUniqueSkus(em, explicitSkus);

    const cleanedIngredients = sanitizeActiveIngredients(dto.activeIngredients);
    const savedProduct = await productRepository.save(
      productRepository.create({
        code: resolvedCode,
        name: dto.name,
        productType: dto.productType,
        categoryId: dto.categoryId,
        activeIngredients: cleanedIngredients,
        normalizedIngredientsKey: buildNormalizedIngredientsKey(cleanedIngredients),
        requiresPrescription: dto.requiresPrescription ?? false,
        isSterile: dto.isSterile ?? false,
        isDisposable: dto.isDisposable ?? true,
        isCoveredByPolicy: dto.isCoveredByPolicy ?? true,
        description: dto.description ?? null,
        isActive: dto.isActive ?? true,
      }),
    );

    await this.createProductVariants(em, savedProduct, dto, userId);
    const hydrated = await productRepository.findOne({
      where: { id: savedProduct.id },
      relations: { category: true, variants: { batches: true } },
    });
    return hydrated ?? savedProduct;
  }

  async updateProduct(id: string, dto: UpdateInventoryProductDto): Promise<InventoryProduct> {
    const product = await this.findOneProduct(id);
    if (dto.categoryId !== undefined && dto.categoryId !== product.categoryId) {
      const cat = await this.categoryRepo.findOne({ where: { id: dto.categoryId } });
      if (!cat) {
        throw new EntityNotFoundException('InventoryCategory', dto.categoryId);
      }
      product.categoryId = dto.categoryId;
      product.category = cat;
    }

    if (dto.code !== undefined && dto.code !== product.code) {
      const existing = await this.productRepo.findOne({ where: { code: dto.code } });
      if (existing) {
        throw new EntityAlreadyExistsException('InventoryProduct', dto.code);
      }
      product.code = dto.code;
    }

    this.applyProductUpdates(product, dto);
    await this.productRepo.save(product);
    return this.findOneProduct(id);
  }

  @Transactional()
  async removeProduct(id: string): Promise<void> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const productRepository = em.getRepository(InventoryProduct);
    const variantRepository = em.getRepository(InventoryProductVariant);

    const product = await productRepository.findOne({
      where: { id },
      relations: { variants: true },
    });
    if (!product) {
      throw new EntityNotFoundException('InventoryProduct', id);
    }

    const variantsWithStock = (product.variants ?? []).filter((v) => Number(v.currentStock) > 0);
    if (variantsWithStock.length > 0) {
      throw new InvalidDomainOperationException(
        `No se puede eliminar "${product.name}" porque tiene variantes con stock disponible.`,
      );
    }
    if (product.variants && product.variants.length > 0) {
      await variantRepository.softRemove(product.variants);
    }
    await productRepository.softRemove(product);
  }

  private async assertCategoryExists(em: EntityManager, categoryId: string): Promise<void> {
    const category = await em
      .getRepository(InventoryCategory)
      .findOne({ where: { id: categoryId } });
    if (!category) {
      throw new EntityNotFoundException('InventoryCategory', categoryId);
    }
  }

  private async resolveProductCode(
    em: EntityManager,
    productRepository: Repository<InventoryProduct>,
    dto: CreateInventoryProductDto,
  ): Promise<string> {
    if (dto.code) {
      const existing = await productRepository.findOne({ where: { code: dto.code } });
      if (existing) {
        throw new EntityAlreadyExistsException('InventoryProduct', dto.code);
      }
      return dto.code;
    }

    const isMed = dto.productType === InventoryProductType.MEDICAMENTO;
    return allocateSequentialCode(
      em,
      isMed ? 'inv_prod_med' : 'inv_prod_mat',
      isMed ? 'MED' : 'MAT',
      4,
      async (c) => Boolean(await productRepository.findOne({ where: { code: c } })),
    );
  }

  private async createProductVariants(
    em: EntityManager,
    savedProduct: InventoryProduct,
    dto: CreateInventoryProductDto,
    userId?: string,
  ): Promise<void> {
    for (let i = 0; i < dto.variants.length; i += 1) {
      await this.variantsService.createVariantInternal(
        em,
        savedProduct.id,
        dto.variants[i],
        userId,
        savedProduct.code,
        i + 1,
      );
    }
  }

  private applyProductUpdates(product: InventoryProduct, dto: UpdateInventoryProductDto): void {
    if (dto.name !== undefined) product.name = dto.name;
    if (dto.productType !== undefined) product.productType = dto.productType;
    if (dto.activeIngredients !== undefined) {
      const cleaned = sanitizeActiveIngredients(dto.activeIngredients);
      product.activeIngredients = cleaned;
      product.normalizedIngredientsKey = buildNormalizedIngredientsKey(cleaned);
    }
    if (dto.requiresPrescription !== undefined)
      product.requiresPrescription = dto.requiresPrescription;
    if (dto.isSterile !== undefined) product.isSterile = dto.isSterile;
    if (dto.isDisposable !== undefined) product.isDisposable = dto.isDisposable;
    if (dto.isCoveredByPolicy !== undefined) product.isCoveredByPolicy = dto.isCoveredByPolicy;
    if (dto.description !== undefined) product.description = dto.description;
    if (dto.isActive !== undefined) product.isActive = dto.isActive;
  }
}
