import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, In, Repository } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import {
  Eventuality,
  EventualityStatus,
  EventualityType,
} from '../../eventualities/entities/eventuality.entity';
import { CreateVitalSignsDto } from '../dto/create-vital-signs.dto';
import { QueryApsVitalSignsDto } from '../dto/query-aps-vital-signs.dto';
import { EventualityVitalSigns } from '../entities/eventuality-vital-signs.entity';
import { calculateBmi, hasAnyVitalSign } from '../helpers/vital-signs.helper';
import type {
  ApsVitalSignsQueueItem,
  VitalSignsRecordView,
} from '../interfaces/vital-signs.interface';

const ACTIVE_APS_STATUSES: readonly EventualityStatus[] = [
  EventualityStatus.DOCTOR_QUEUE,
  EventualityStatus.CLINIC_PROCESS,
];

@Injectable()
export class NursingVitalSignsService {
  private readonly logger = new Logger(NursingVitalSignsService.name);

  constructor(
    @InjectRepository(EventualityVitalSigns)
    private readonly vitalSignsRepo: Repository<EventualityVitalSigns>,
    @InjectRepository(Eventuality)
    private readonly eventualityRepo: Repository<Eventuality>,
  ) {}

  /**
   * Lista pacientes de APS en cola médica (`DOCTOR_QUEUE`) o asignados a un médico específico en proceso,
   * excluyendo citas agendadas (`CONSULTATION` / `SCHEDULED`), junto a su última toma de signos vitales.
   */
  async getApsQueue(query: QueryApsVitalSignsDto): Promise<ApsVitalSignsQueueItem[]> {
    const qb = this.eventualityRepo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.person', 'person')
      .leftJoinAndSelect('e.doctor', 'doctor')
      .where('e.type = :type', { type: EventualityType.APS })
      .andWhere('e.status IN (:...statuses)', { statuses: ACTIVE_APS_STATUSES })
      .orderBy('COALESCE(e.queueSortAt, e.admissionDate, e.createdAt)', 'ASC')
      .addOrderBy('e.createdAt', 'ASC');

    if (query.search) {
      const pattern = `%${query.search}%`;
      qb.andWhere(
        new Brackets((sub) => {
          sub
            .where('person.name ILIKE :pattern', { pattern })
            .orWhere('person.identityCard ILIKE :pattern', { pattern })
            .orWhere('e.claimNumber ILIKE :pattern', { pattern })
            .orWhere('e.queueNumber ILIKE :pattern', { pattern });
        }),
      );
    }

    const eventualities = await qb.getMany();
    if (eventualities.length === 0) return [];

    const ids = eventualities.map((item) => item.id);
    const allReadings = await this.vitalSignsRepo.find({
      where: { eventualityId: In(ids) },
      relations: { recordedBy: { doctor: true } },
      order: { recordedAt: 'DESC', createdAt: 'DESC' },
    });

    const grouped = this.groupReadingsByEventuality(allReadings);
    return eventualities.map((evt) => this.mapQueueItem(evt, grouped.get(evt.id) ?? []));
  }

  /**
   * Retorna el historial cronológico (más reciente primero) de signos vitales de una eventualidad.
   */
  async findByEventuality(eventualityId: string): Promise<VitalSignsRecordView[]> {
    const eventuality = await this.eventualityRepo.findOne({ where: { id: eventualityId } });
    if (!eventuality) {
      throw new EntityNotFoundException('Eventualidad', eventualityId);
    }

    const readings = await this.vitalSignsRepo.find({
      where: { eventualityId },
      relations: { recordedBy: { doctor: true } },
      order: { recordedAt: 'DESC', createdAt: 'DESC' },
    });

    return readings.map((reading) => this.mapRecordView(reading));
  }

  /**
   * Registra una nueva toma de signos vitales para un paciente APS y calcula automáticamente el IMC.
   */
  async create(dto: CreateVitalSignsDto, recordedByUserId: string): Promise<VitalSignsRecordView> {
    const eventuality = await this.eventualityRepo.findOne({ where: { id: dto.eventualityId } });
    if (!eventuality) {
      throw new EntityNotFoundException('Eventualidad', dto.eventualityId);
    }
    if (eventuality.type !== EventualityType.APS) {
      throw new InvalidDomainOperationException(
        'Solo se pueden registrar signos vitales desde la cola de enfermería para atenciones de tipo APS (no citas).',
      );
    }
    if (!hasAnyVitalSign(dto)) {
      throw new InvalidDomainOperationException(
        'Debe ingresar al menos un valor de signos vitales para guardar el registro.',
      );
    }

    const bmi = calculateBmi(dto.weightKg, dto.heightCm);
    const entity = this.vitalSignsRepo.create({
      eventualityId: eventuality.id,
      recordedById: recordedByUserId,
      systolicBp: dto.systolicBp ?? null,
      diastolicBp: dto.diastolicBp ?? null,
      heartRate: dto.heartRate ?? null,
      respiratoryRate: dto.respiratoryRate ?? null,
      temperatureC: dto.temperatureC ?? null,
      oxygenSaturation: dto.oxygenSaturation ?? null,
      weightKg: dto.weightKg ?? null,
      heightCm: dto.heightCm ?? null,
      bmi,
      bloodGlucose: dto.bloodGlucose ?? null,
      notes: dto.notes ?? null,
      recordedAt: new Date(),
    });

    const saved = await this.vitalSignsRepo.save(entity);
    this.logger.log(
      `Signos vitales registrados (vitalSignsId=${saved.id}, eventualityId=${eventuality.id})`,
    );

    const hydrated = await this.vitalSignsRepo.findOne({
      where: { id: saved.id },
      relations: { recordedBy: { doctor: true } },
    });
    return this.mapRecordView(hydrated ?? saved);
  }

  private groupReadingsByEventuality(
    readings: readonly EventualityVitalSigns[],
  ): Map<string, EventualityVitalSigns[]> {
    const map = new Map<string, EventualityVitalSigns[]>();
    for (const reading of readings) {
      const list = map.get(reading.eventualityId) ?? [];
      list.push(reading);
      map.set(reading.eventualityId, list);
    }
    return map;
  }

  private mapQueueItem(
    evt: Eventuality,
    readings: readonly EventualityVitalSigns[],
  ): ApsVitalSignsQueueItem {
    const person = evt.person;
    const doctor = evt.doctor;
    const identity = person
      ? `${person.typeIdentityCard ?? 'V'}-${person.identityCard ?? ''}`
      : 'Sin cédula';
    const doctorName = doctor ? `${doctor.firstName} ${doctor.lastName}`.trim() : null;

    return {
      eventualityId: evt.id,
      claimNumber: evt.claimNumber ?? null,
      queueNumber: evt.queueNumber ?? null,
      status: evt.status,
      admissionDate: (evt.admissionDate ?? evt.createdAt).toISOString(),
      calledAt: evt.calledAt ? evt.calledAt.toISOString() : null,
      patientId: evt.personId,
      patientName: person?.name ?? 'Paciente',
      patientIdentityCard: identity,
      doctorId: evt.doctorId ?? null,
      doctorName,
      doctorSpecialty: doctor?.specialty ?? null,
      readingsCount: readings.length,
      latestVitalSigns: readings.length > 0 ? this.mapRecordView(readings[0]) : null,
    };
  }

  private mapRecordView(record: EventualityVitalSigns): VitalSignsRecordView {
    const doc = record.recordedBy?.doctor;
    const recordedByLabel = doc
      ? `${doc.firstName} ${doc.lastName}`.trim()
      : (record.recordedBy?.email ?? 'Enfermería');

    return {
      id: record.id,
      eventualityId: record.eventualityId,
      recordedById: record.recordedById,
      recordedByLabel,
      systolicBp: record.systolicBp ?? null,
      diastolicBp: record.diastolicBp ?? null,
      heartRate: record.heartRate ?? null,
      respiratoryRate: record.respiratoryRate ?? null,
      temperatureC: record.temperatureC ?? null,
      oxygenSaturation: record.oxygenSaturation ?? null,
      weightKg: record.weightKg ?? null,
      heightCm: record.heightCm ?? null,
      bmi: record.bmi ?? null,
      bloodGlucose: record.bloodGlucose ?? null,
      notes: record.notes ?? null,
      recordedAt: record.recordedAt.toISOString(),
    };
  }
}
