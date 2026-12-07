import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  EntityAlreadyExistsException,
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions';
import { HealthCategory } from '../../contracts/entities/health-declaration.entity';
import { CreateMedicalServiceDto } from '../dto/create-medical-service.dto';
import { QueryMedicalServicesDto } from '../dto/query-medical-services.dto';
import { UpdateMedicalServiceDto } from '../dto/update-medical-service.dto';
import { MedicalService } from '../entities/medical-service.entity';
import { PlanStatus } from '../entities/plan.entity';
import { PlanService } from '../entities/plan-service.entity';
import { ServiceCategory } from '../entities/service-category.entity';
import { MedicalServiceType } from '../enums/medical-service-type.enum';

@Injectable()
export class MedicalServicesService {
  constructor(
    @InjectRepository(MedicalService)
    private readonly medicalServiceRepository: Repository<MedicalService>,
    @InjectRepository(ServiceCategory)
    private readonly categoryRepository: Repository<ServiceCategory>,
    @InjectRepository(PlanService)
    private readonly planServiceRepository: Repository<PlanService>,
  ) {}

  async create(createMedicalServiceDto: CreateMedicalServiceDto): Promise<MedicalService> {
    const category = await this.categoryRepository.findOne({
      where: { id: createMedicalServiceDto.categoryId },
    });

    if (!category) {
      throw new EntityNotFoundException('ServiceCategory', createMedicalServiceDto.categoryId);
    }

    const existing = await this.medicalServiceRepository.findOne({
      where: { code: createMedicalServiceDto.code },
    });

    if (existing) {
      throw new EntityAlreadyExistsException('MedicalService', createMedicalServiceDto.code);
    }

    const medicalService = this.medicalServiceRepository.create({
      code: createMedicalServiceDto.code,
      name: createMedicalServiceDto.name,
      description: createMedicalServiceDto.description,
      serviceType: createMedicalServiceDto.serviceType ?? MedicalServiceType.OTRO,
      categoryId: createMedicalServiceDto.categoryId,
      cost: createMedicalServiceDto.cost ?? 0,
      salePrice: createMedicalServiceDto.salePrice ?? null,
      linkedHealthCategories: createMedicalServiceDto.linkedHealthCategories ?? [],
      isActive: createMedicalServiceDto.isActive ?? true,
    });

    return this.medicalServiceRepository.save(medicalService);
  }

  async findAll(query?: QueryMedicalServicesDto): Promise<MedicalService[]> {
    const hasFilters = Boolean(
      query?.search || query?.serviceType || query?.categoryId || query?.isActive !== undefined,
    );

    if (!hasFilters) {
      return this.medicalServiceRepository.find({
        relations: { category: true },
        order: { name: 'ASC' },
      });
    }

    const qb = this.medicalServiceRepository
      .createQueryBuilder('ms')
      .leftJoinAndSelect('ms.category', 'category');

    if (query?.search) {
      qb.andWhere('(ms.name ILIKE :q OR ms.code ILIKE :q)', { q: `%${query.search}%` });
    }
    if (query?.serviceType) {
      qb.andWhere('ms.serviceType = :serviceType', { serviceType: query.serviceType });
    }
    if (query?.categoryId) {
      qb.andWhere('ms.categoryId = :categoryId', { categoryId: query.categoryId });
    }
    if (query?.isActive !== undefined) {
      qb.andWhere('ms.isActive = :isActive', { isActive: query.isActive });
    }

    return qb.orderBy('ms.name', 'ASC').getMany();
  }

  async findOne(id: string): Promise<MedicalService> {
    const service = await this.medicalServiceRepository.findOne({
      where: { id },
      relations: { category: true },
    });

    if (!service) {
      throw new EntityNotFoundException('MedicalService', id);
    }

    return service;
  }

  async update(
    id: string,
    updateMedicalServiceDto: UpdateMedicalServiceDto,
  ): Promise<MedicalService> {
    const service = await this.findOne(id);

    const currentCategoryId = service.categoryId ?? service.category?.id;
    if (
      updateMedicalServiceDto.categoryId &&
      updateMedicalServiceDto.categoryId !== currentCategoryId
    ) {
      const category = await this.categoryRepository.findOne({
        where: { id: updateMedicalServiceDto.categoryId },
      });

      if (!category) {
        throw new EntityNotFoundException('ServiceCategory', updateMedicalServiceDto.categoryId);
      }

      service.category = category;
      service.categoryId = category.id;
    }

    if (updateMedicalServiceDto.code && updateMedicalServiceDto.code !== service.code) {
      const existing = await this.medicalServiceRepository.findOne({
        where: { code: updateMedicalServiceDto.code },
      });

      if (existing && existing.id !== id) {
        throw new EntityAlreadyExistsException('MedicalService', updateMedicalServiceDto.code);
      }
    }

    if (updateMedicalServiceDto.code !== undefined) {
      service.code = updateMedicalServiceDto.code;
    }
    if (updateMedicalServiceDto.name !== undefined) {
      service.name = updateMedicalServiceDto.name;
    }
    if (updateMedicalServiceDto.description !== undefined) {
      service.description = updateMedicalServiceDto.description;
    }
    if (updateMedicalServiceDto.serviceType !== undefined) {
      service.serviceType = updateMedicalServiceDto.serviceType;
    }
    if (updateMedicalServiceDto.linkedHealthCategories !== undefined) {
      service.linkedHealthCategories = updateMedicalServiceDto.linkedHealthCategories;
    }
    if (updateMedicalServiceDto.cost !== undefined) {
      service.cost = updateMedicalServiceDto.cost;
    }
    if (updateMedicalServiceDto.salePrice !== undefined) {
      service.salePrice = updateMedicalServiceDto.salePrice;
    }
    if (updateMedicalServiceDto.isActive !== undefined) {
      service.isActive = updateMedicalServiceDto.isActive;
    }

    return this.medicalServiceRepository.save(service);
  }

  async remove(id: string): Promise<MedicalService> {
    const service = await this.findOne(id);

    const activePlanCount = await this.planServiceRepository.count({
      where: {
        medicalServiceId: id,
        plan: { status: PlanStatus.ACTIVE },
      },
    });

    if (activePlanCount > 0) {
      throw new InvalidDomainOperationException(
        'No se puede eliminar el servicio médico porque está asociado a planes activos.',
      );
    }

    return this.medicalServiceRepository.softRemove(service);
  }

  async findByHealthCategories(categories: HealthCategory[]): Promise<MedicalService[]> {
    if (!categories || categories.length === 0) {
      return [];
    }

    return this.medicalServiceRepository
      .createQueryBuilder('ms')
      .leftJoinAndSelect('ms.category', 'category')
      .where('ms.is_active = :isActive', { isActive: true })
      .andWhere('ms.linked_health_categories && ARRAY[:...categories]::text[]', {
        categories,
      })
      .orderBy('ms.name', 'ASC')
      .getMany();
  }
}
