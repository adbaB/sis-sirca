import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { CreateFixedChargeDto } from '../dto/create-fixed-charge.dto';
import { FindFixedChargesDto } from '../dto/find-fixed-charges.dto';
import { UpdateFixedChargeDto } from '../dto/update-fixed-charge.dto';
import { ConsumptionCategory } from '../entities/eventuality-extraction-detail.entity';
import { EventualityTypeFixedCharge } from '../entities/eventuality-type-fixed-charge.entity';
import { EventualityType } from '../enums/eventuality.enum';

@Injectable()
export class EventualityFixedChargeService {
  private readonly logger = new Logger(EventualityFixedChargeService.name);

  constructor(
    @InjectRepository(EventualityTypeFixedCharge)
    private readonly fixedChargeRepo: Repository<EventualityTypeFixedCharge>,
    @InjectRepository(MedicalService)
    private readonly medicalServiceRepo: Repository<MedicalService>,
  ) {}

  async findAll(query: FindFixedChargesDto): Promise<EventualityTypeFixedCharge[]> {
    const where: FindOptionsWhere<EventualityTypeFixedCharge> = {};
    if (query.eventualityType) {
      where.eventualityType = query.eventualityType;
    }
    if (!query.includeInactive) {
      where.isActive = true;
    }

    return this.fixedChargeRepo.find({
      where,
      relations: { medicalService: true },
      order: {
        eventualityType: 'ASC',
        sortOrder: 'ASC',
        createdAt: 'ASC',
      },
    });
  }

  async create(dto: CreateFixedChargeDto): Promise<EventualityTypeFixedCharge> {
    const medicalService = await this.findActiveMedicalServiceOrFail(dto.medicalServiceId);

    const sortOrder =
      dto.sortOrder !== undefined
        ? dto.sortOrder
        : await this.resolveNextSortOrder(dto.eventualityType);

    const entity = this.fixedChargeRepo.create({
      eventualityType: dto.eventualityType,
      medicalServiceId: medicalService.id,
      category: dto.category ?? ConsumptionCategory.SERVICIO,
      itemName: dto.itemName || medicalService.name,
      quantity: Number(dto.quantity),
      unitCost:
        dto.unitCost !== undefined ? Number(dto.unitCost) : Number(medicalService.cost || 0),
      isActive: dto.isActive ?? true,
      sortOrder,
    });

    const saved = await this.fixedChargeRepo.save(entity);
    this.logger.log(
      `Cargo fijo creado fixedChargeId=${saved.id} eventualityType=${saved.eventualityType} medicalServiceId=${medicalService.id}`,
    );

    return this.findOneOrFail(saved.id);
  }

  async update(id: string, dto: UpdateFixedChargeDto): Promise<EventualityTypeFixedCharge> {
    const existing = await this.findOneOrFail(id);

    if (dto.medicalServiceId !== undefined) {
      const medicalService = await this.findActiveMedicalServiceOrFail(dto.medicalServiceId);
      existing.medicalServiceId = medicalService.id;
      existing.medicalService = medicalService;
      if (dto.itemName === undefined) {
        existing.itemName = medicalService.name;
      }
    }

    if (dto.eventualityType !== undefined) existing.eventualityType = dto.eventualityType;
    if (dto.category !== undefined) existing.category = dto.category;
    if (dto.itemName !== undefined) existing.itemName = dto.itemName;
    if (dto.quantity !== undefined) existing.quantity = Number(dto.quantity);
    if (dto.unitCost !== undefined) existing.unitCost = Number(dto.unitCost);
    if (dto.isActive !== undefined) existing.isActive = dto.isActive;
    if (dto.sortOrder !== undefined) existing.sortOrder = dto.sortOrder;

    await this.fixedChargeRepo.save(existing);
    this.logger.log(
      `Cargo fijo actualizado fixedChargeId=${existing.id} eventualityType=${existing.eventualityType}`,
    );

    return this.findOneOrFail(existing.id);
  }

  async remove(id: string): Promise<{ readonly deleted: true; readonly id: string }> {
    const existing = await this.findOneOrFail(id);
    await this.fixedChargeRepo.remove(existing);
    this.logger.log(
      `Cargo fijo eliminado fixedChargeId=${id} eventualityType=${existing.eventualityType}`,
    );
    return { deleted: true, id };
  }

  private async findOneOrFail(id: string): Promise<EventualityTypeFixedCharge> {
    const found = await this.fixedChargeRepo.findOne({
      where: { id },
      relations: { medicalService: true },
    });
    if (!found) {
      throw new EntityNotFoundException('Cargo fijo', id);
    }
    return found;
  }

  private async findActiveMedicalServiceOrFail(medicalServiceId: string): Promise<MedicalService> {
    const service = await this.medicalServiceRepo.findOne({
      where: { id: medicalServiceId },
    });
    if (!service) {
      throw new EntityNotFoundException('Servicio médico', medicalServiceId);
    }
    if (service.isActive === false) {
      throw new InvalidDomainOperationException(
        'El servicio médico seleccionado se encuentra inactivo en el catálogo.',
      );
    }
    return service;
  }

  private async resolveNextSortOrder(eventualityType: EventualityType): Promise<number> {
    const last = await this.fixedChargeRepo.findOne({
      where: { eventualityType },
      order: { sortOrder: 'DESC' },
      select: { id: true, sortOrder: true },
    });
    return last ? last.sortOrder + 1 : 0;
  }
}
