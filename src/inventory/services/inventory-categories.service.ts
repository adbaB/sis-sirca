import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityAlreadyExistsException,
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import {
  CreateInventoryCategoryDto,
  UpdateInventoryCategoryDto,
} from '../dto/inventory-category.dto';
import { InventoryCategory, InventoryCategoryScope } from '../entities/inventory-category.entity';
import { InventoryProduct } from '../entities/inventory-product.entity';
import { allocateSequentialCode } from '../helpers/inventory-code-generator.helper';

@Injectable()
export class InventoryCategoriesService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(InventoryCategory)
    private readonly categoryRepo: Repository<InventoryCategory>,
    @InjectRepository(InventoryProduct)
    private readonly productRepo: Repository<InventoryProduct>,
  ) {}

  async findAll(): Promise<InventoryCategory[]> {
    return this.categoryRepo.find({
      order: { name: 'ASC' },
    });
  }

  async findOne(id: string): Promise<InventoryCategory> {
    const category = await this.categoryRepo.findOne({ where: { id } });
    if (!category) {
      throw new EntityNotFoundException('InventoryCategory', id);
    }
    return category;
  }

  @Transactional()
  async create(dto: CreateInventoryCategoryDto): Promise<InventoryCategory> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const catRepository = em.getRepository(InventoryCategory);

    let resolvedCode = dto.code;
    if (resolvedCode) {
      const existing = await catRepository.findOne({ where: { code: resolvedCode } });
      if (existing) {
        throw new EntityAlreadyExistsException('InventoryCategory', resolvedCode);
      }
    } else {
      resolvedCode = await allocateSequentialCode(em, 'inv_category_code', 'CAT', 3, async (c) =>
        Boolean(await catRepository.findOne({ where: { code: c } })),
      );
    }

    const entity = catRepository.create({
      code: resolvedCode,
      name: dto.name,
      typeScope: dto.typeScope ?? InventoryCategoryScope.AMBOS,
      description: dto.description ?? null,
      isActive: dto.isActive ?? true,
    });

    return catRepository.save(entity);
  }

  async update(id: string, dto: UpdateInventoryCategoryDto): Promise<InventoryCategory> {
    const category = await this.findOne(id);

    if (dto.code !== undefined && dto.code !== category.code) {
      const existing = await this.categoryRepo.findOne({
        where: { code: dto.code },
      });
      if (existing) {
        throw new EntityAlreadyExistsException('InventoryCategory', dto.code);
      }
      category.code = dto.code;
    }

    if (dto.name !== undefined) category.name = dto.name;
    if (dto.typeScope !== undefined) category.typeScope = dto.typeScope;
    if (dto.description !== undefined) {
      category.description = dto.description && dto.description.length > 0 ? dto.description : null;
    }
    if (dto.isActive !== undefined) category.isActive = dto.isActive;

    return this.categoryRepo.save(category);
  }

  async remove(id: string): Promise<void> {
    const category = await this.findOne(id);
    const productsCount = await this.productRepo.count({
      where: { categoryId: id },
    });

    if (productsCount > 0) {
      throw new InvalidDomainOperationException(
        `No se puede eliminar la categoría "${category.name}" porque tiene ${productsCount} producto(s) asociado(s).`,
      );
    }

    await this.categoryRepo.softRemove(category);
  }
}
