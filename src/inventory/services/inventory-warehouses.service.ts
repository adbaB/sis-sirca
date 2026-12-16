import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityAlreadyExistsException,
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { CreateInventoryWarehouseDto } from '../dto/create-inventory-warehouse.dto';
import { QueryInventoryWarehousesDto } from '../dto/query-inventory-warehouses.dto';
import { UpdateInventoryWarehouseDto } from '../dto/update-inventory-warehouse.dto';
import { InventoryWarehouse } from '../entities/inventory-warehouse.entity';
import {
  assertWarehouseCanBeDeactivated,
  filterWarehousesByCapability,
} from '../helpers/inventory-warehouse.helper';
import { InventoryBatch, InventoryBatchStatus } from '../entities/inventory-batch.entity';
import { roundQuantity } from '../helpers/inventory-domain.helper';

@Injectable()
export class InventoryWarehousesService {
  private readonly logger = new Logger(InventoryWarehousesService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(InventoryWarehouse)
    private readonly warehouseRepo: Repository<InventoryWarehouse>,
  ) {}

  async findAll(query: QueryInventoryWarehousesDto = {}): Promise<InventoryWarehouse[]> {
    const warehouses = await this.warehouseRepo.find({
      where: query.includeInactive ? undefined : { isActive: true },
      order: { isDefault: 'DESC', name: 'ASC' },
    });
    if (query.capability) {
      return filterWarehousesByCapability(warehouses, query.capability);
    }
    return warehouses;
  }

  async findOne(id: string): Promise<InventoryWarehouse> {
    const found = await this.warehouseRepo.findOne({ where: { id } });
    if (!found) {
      throw new EntityNotFoundException('InventoryWarehouse', id);
    }
    return found;
  }

  @Transactional()
  async create(dto: CreateInventoryWarehouseDto): Promise<InventoryWarehouse> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const repo = em.getRepository(InventoryWarehouse);

    const existing = await repo.findOne({ where: { code: dto.code } });
    if (existing) {
      throw new EntityAlreadyExistsException('InventoryWarehouse', dto.code);
    }

    const willBeDefault = dto.isDefault ?? false;
    const willBeActive = willBeDefault ? true : (dto.isActive ?? true);
    if (willBeDefault) {
      await repo.update({ isDefault: true }, { isDefault: false });
    }

    const saved = await repo.save(
      repo.create({
        code: dto.code,
        name: dto.name,
        description: dto.description ?? null,
        isDefault: willBeDefault,
        allowsDispatch: dto.allowsDispatch ?? false,
        allowsTreatmentApplication: dto.allowsTreatmentApplication ?? false,
        isActive: willBeActive,
      }),
    );
    this.logger.log(`Almacén creado warehouseId=${saved.id} code=${saved.code}`);
    return saved;
  }

  @Transactional()
  async update(id: string, dto: UpdateInventoryWarehouseDto): Promise<InventoryWarehouse> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const repo = em.getRepository(InventoryWarehouse);
    const warehouse = await repo.findOne({ where: { id } });
    if (!warehouse) {
      throw new EntityNotFoundException('InventoryWarehouse', id);
    }

    if (dto.code !== undefined && dto.code !== warehouse.code) {
      const duplicate = await repo.findOne({ where: { code: dto.code } });
      if (duplicate) {
        throw new EntityAlreadyExistsException('InventoryWarehouse', dto.code);
      }
      warehouse.code = dto.code;
    }

    if (dto.isDefault === false && warehouse.isDefault) {
      throw new InvalidDomainOperationException(
        'Debe asignar otro almacén como principal antes de desmarcar el almacén por defecto actual.',
      );
    }

    const nextIsActive = dto.isActive ?? warehouse.isActive;
    if (dto.isActive === false && warehouse.isActive) {
      const activeStock = await this.getWarehouseActiveStockInTx(em, warehouse.id);
      assertWarehouseCanBeDeactivated(warehouse, activeStock);
    }

    if (dto.isDefault === true && !warehouse.isDefault) {
      if (!nextIsActive) {
        throw new InvalidDomainOperationException(
          'Un almacén inactivo no puede establecerse como almacén por defecto.',
        );
      }
      await repo.update({ isDefault: true }, { isDefault: false });
      warehouse.isDefault = true;
    }

    if (dto.name !== undefined) warehouse.name = dto.name;
    if (dto.description !== undefined) warehouse.description = dto.description;
    if (dto.allowsDispatch !== undefined) warehouse.allowsDispatch = dto.allowsDispatch;
    if (dto.allowsTreatmentApplication !== undefined) {
      warehouse.allowsTreatmentApplication = dto.allowsTreatmentApplication;
    }
    warehouse.isActive = nextIsActive;

    const saved = await repo.save(warehouse);
    this.logger.log(`Almacén actualizado warehouseId=${saved.id}`);
    return saved;
  }

  @Transactional()
  async remove(id: string): Promise<void> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const repo = em.getRepository(InventoryWarehouse);
    const warehouse = await repo.findOne({ where: { id } });
    if (!warehouse) {
      throw new EntityNotFoundException('InventoryWarehouse', id);
    }
    const activeStock = await this.getWarehouseActiveStockInTx(em, warehouse.id);
    assertWarehouseCanBeDeactivated(warehouse, activeStock);
    await repo.softRemove(warehouse);
    this.logger.log(`Almacén eliminado warehouseId=${warehouse.id}`);
  }

  private async getWarehouseActiveStockInTx(
    em: EntityManager,
    warehouseId: string,
  ): Promise<number> {
    const batches = await em.getRepository(InventoryBatch).find({
      where: { warehouseId, status: InventoryBatchStatus.ACTIVE },
      select: ['id', 'availableQuantity'],
    });
    const total = batches.reduce((acc, b) => acc + Number(b.availableQuantity || 0), 0);
    return roundQuantity(total);
  }
}
