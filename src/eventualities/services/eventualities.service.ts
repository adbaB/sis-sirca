import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  ConsumptionCategory,
  EventualityExtractionDetail,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { EventualityMedicalReport } from '../entities/eventuality-medical-report.entity';
import { EventualityMovement } from '../entities/eventuality-movement.entity';
import { EventualityProviderInvoice } from '../entities/eventuality-provider-invoice.entity';
import { EventualityTreatmentItem } from '../entities/eventuality-treatment-item.entity';
import {
  EventualityServiceRequest,
  ServiceRequestStatus,
} from '../entities/eventuality-service-request.entity';
import { Doctor } from '../../doctors/entities/doctor.entity';
import { MedicalService } from '../../plans/entities/medical-service.entity';
import { User } from '../../users/entities/user.entity';
import { Person } from '../../persons/entities/person.entity';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { ContractStatus } from '../../contracts/entities/contract.entity';
import { CoveragePeriodStatus } from '../../contracts/entities/contract-coverage-period.entity';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { AwsService } from '../../aws/aws.service';
import {
  EventualityOcrService,
  ExtractedConsumptionSheetResult,
  ExtractedProviderInvoiceResult,
} from './eventuality-ocr.service';
import { EventualityHospitalizationService } from './eventuality-hospitalization.service';
import { EventualityFinalizationService } from './eventuality-finalization.service';
import { EventualityStudyService } from './eventuality-study.service';
import { EventualityClinicalAttentionService } from './eventuality-clinical-attention.service';
import { ServiceFrequencyService } from './service-frequency.service';
import { EventualityQueueService } from './eventuality-queue.service';
import { ExchangeRateService } from '../../exchange-rate/services/exchange-rate.service';
import { MetaWhatsappService } from '../../chatbot/services/meta-whatsapp.service';
import { normalizeWhatsappPhone } from '../../chatbot/utils/phone.util';
import { WHATSAPP_TEMPLATES } from '../../chatbot/constants/whatsapp-templates.contants';
import { formatToISODateString, getCaracasTodayJSDate } from '../../common/utils/date.util';
import { generateClaimNumber } from '../helpers/claim-number-generator.helper';
import { createApsDraftMedicalReport } from '../helpers/consultation-artifacts.helper';
import { calculateCoverageCapAndExcess } from '../helpers/eventuality-hospitalization.helper';
import {
  buildOcrExtractionDetailPayloads,
  computeMergedConsumptionTotals,
  partitionConsumptionItemsForOcrReplace,
} from '../helpers/eventuality-consumption-merge.helper';
import {
  buildEventualityApprovalBroadcastMessage,
  buildEventualityRejectionBroadcastMessage,
  deduplicateNotificationPhones,
  extractWhatsappActorPhone,
} from '../helpers/eventuality-notification.helper';
import { EVENTUALITY_CLINICAL_RELATIONS } from '../helpers/eventuality-clinical-attention.helper';
import { applyEventualityListFilters } from '../helpers/eventuality-query.helper';
import {
  applyExcludeInternalInterconsultations,
  attachPendingExternalRequestsCount,
} from '../helpers/eventuality-pending-requests.helper';
import { assertServiceCoveredForAffiliation } from '../helpers/service-eligibility.helper';
import { summarizeFixedChargesCost } from '../helpers/eventuality-fixed-charges.helper';
import {
  applyFixedChargesInTx,
  loadActiveFixedChargesInTx,
} from '../helpers/eventuality-fixed-charges-tx.helper';
import { CreateEmergencyDto } from '../dto/create-emergency.dto';
import { CreateHospitalizationDto } from '../dto/create-hospitalization.dto';
import { UploadConsumptionSheetDto } from '../dto/upload-consumption-sheet.dto';
import { CreateApsDto } from '../dto/create-aps.dto';
import { CreateFromRequestsDto } from '../dto/create-from-requests.dto';
import { CreateGeneralEventualityDto } from '../dto/create-general-eventuality.dto';
import { SaveApsConsultationDto } from '../dto/save-aps-consultation.dto';
import { FindServiceRequestsDto } from '../dto/find-service-requests.dto';
import { UploadMedicalReportDto } from '../dto/upload-medical-report.dto';
import { UpdateMedicalReportDataDto } from '../dto/update-medical-report-data.dto';
import { UpdateExtractionDetailsDto } from '../dto/update-extraction-details.dto';
import { AddProviderInvoiceDto } from '../dto/add-provider-invoice.dto';
import { FindEventualitiesDto } from '../dto/find-eventualities.dto';
import {
  ConsumptionAlertConfigResponse,
  UpdateConsumptionAlertConfigDto,
} from '../dto/update-consumption-alert-config.dto';
import { RejectEventualityDto } from '../dto/reject-eventuality.dto';
import { PaginatedResult } from '../../common/interfaces/paginated-result.interface';
import { paginateQueryBuilder } from '../../common/utils/pagination.util';

@Injectable()
export class EventualitiesService {
  private readonly logger = new Logger(EventualitiesService.name);

  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(Eventuality)
    private readonly eventualityRepo: Repository<Eventuality>,
    @InjectRepository(EventualityExtractionDetail)
    private readonly extractionDetailRepo: Repository<EventualityExtractionDetail>,
    @InjectRepository(EventualityMedicalReport)
    private readonly medicalReportRepo: Repository<EventualityMedicalReport>,
    @InjectRepository(EventualityMovement)
    private readonly movementRepo: Repository<EventualityMovement>,
    @InjectRepository(EventualityProviderInvoice)
    private readonly invoiceRepo: Repository<EventualityProviderInvoice>,
    @InjectRepository(Person)
    private readonly personRepo: Repository<Person>,
    @InjectRepository(ContractPerson)
    private readonly contractPersonRepo: Repository<ContractPerson>,
    @InjectRepository(EventualityTreatmentItem)
    private readonly treatmentItemRepo: Repository<EventualityTreatmentItem>,
    @InjectRepository(EventualityServiceRequest)
    private readonly serviceRequestRepo: Repository<EventualityServiceRequest>,
    @InjectRepository(Doctor)
    private readonly doctorRepo: Repository<Doctor>,
    @InjectRepository(MedicalService)
    private readonly medicalServiceRepo: Repository<MedicalService>,
    private readonly coveragePeriodService: CoveragePeriodService,
    private readonly systemSettingsService: SystemSettingsService,
    private readonly awsService: AwsService,
    private readonly eventualityOcrService: EventualityOcrService,
    private readonly metaWhatsappService: MetaWhatsappService,
    private readonly exchangeRateService: ExchangeRateService,
    private readonly eventualityHospitalizationService: EventualityHospitalizationService,
    private readonly eventualityFinalizationService: EventualityFinalizationService,
    private readonly eventualityStudyService: EventualityStudyService,
    private readonly eventualityClinicalAttentionService: EventualityClinicalAttentionService,
    private readonly serviceFrequencyService: ServiceFrequencyService,
    private readonly eventualityQueueService: EventualityQueueService,
  ) {}

  /**
   * Registra una Solicitud de Hospitalización delegando al sub-servicio especializado.
   */
  async requestHospitalization(dto: CreateHospitalizationDto): Promise<Eventuality> {
    return this.eventualityHospitalizationService.requestHospitalization(dto);
  }

  /**
   * Crea una eventualidad de tipo EMERGENCIA.
   * Valida contrato activo, vigencia anual y cobertura disponible.
   * Genera número de siniestro atómico y bloquea preventivamente el saldo en la póliza.
   */
  async createEmergency(dto: CreateEmergencyDto): Promise<Eventuality> {
    const result = await this.dataSource.transaction(async (manager: EntityManager) => {
      // 1. Validar existencia del paciente
      const person = await manager.getRepository(Person).findOne({
        where: { id: dto.personId },
      });
      if (!person) {
        throw new NotFoundException(`Persona con ID "${dto.personId}" no encontrada.`);
      }

      // 2. Validar afiliación contractual
      const cp = await manager.getRepository(ContractPerson).findOne({
        where: { id: dto.contractPersonId },
        relations: ['contract', 'plan', 'person', 'person.plan'],
      });
      if (!cp) {
        throw new NotFoundException(`Afiliación con ID "${dto.contractPersonId}" no encontrada.`);
      }

      if (cp.person?.id !== person.id) {
        throw new BadRequestException(
          'La afiliación contractual no corresponde a la persona indicada.',
        );
      }

      const contract = cp.contract;
      if (!contract) {
        throw new BadRequestException('La afiliación no tiene un contrato asociado.');
      }

      // 3. Validar estado del contrato
      if (contract.status !== ContractStatus.ACTIVE) {
        throw new BadRequestException(
          `El contrato "${contract.code}" no se encuentra activo (estado: ${contract.status}). No se pueden aperturar eventualidades.`,
        );
      }

      // 4. Validar vigencia de fechas [startDate, expirationDate]
      const now = new Date();
      if (contract.startDate && new Date(contract.startDate) > now) {
        throw new BadRequestException(
          `El contrato aún no ha iniciado su vigencia (inicio: ${contract.startDate}).`,
        );
      }
      if (contract.expirationDate && new Date(contract.expirationDate) < now) {
        throw new BadRequestException(
          `El contrato ha expirado su vigencia anual (vencimiento: ${contract.expirationDate}). Requiere renovación.`,
        );
      }

      // 5. Obtener período anual de cobertura activo
      const period = await this.coveragePeriodService.getOrCreateActivePeriod(cp.id, manager);

      if (Number(period.remainingCoverage) <= 0) {
        throw new BadRequestException(
          `El afiliado no posee cobertura disponible en su período anual vigente (Saldo restante: $0.00).`,
        );
      }

      // 6. Determinar factor de venta
      const effectivePlan = cp.plan ?? cp.person?.plan;
      const planFactor = effectivePlan?.profitFactor ? Number(effectivePlan.profitFactor) : null;
      const globalFactor = await this.systemSettingsService.getNumeric(
        'DEFAULT_SERVICE_PRICE_FACTOR',
        2.0,
      );
      const appliedFactor = planFactor ?? globalFactor;

      // 7. Determinar monto a bloquear y evaluar umbral de alerta (incluyendo cargos fijos del tipo)
      const fixedCharges = await loadActiveFixedChargesInTx(manager, EventualityType.EMERGENCY);
      const fixedChargesCoverage = Number(
        (summarizeFixedChargesCost(fixedCharges) * appliedFactor).toFixed(2),
      );
      const estimatedCost = Number(dto.estimatedCost || 0);
      const estimatedCoverageToLock = Number((estimatedCost * appliedFactor).toFixed(2));

      const initialCoverage = Number(period.initialCoverage) || 0;
      const consumedCoverage = Number(period.consumedCoverage) || 0;
      const reservedCoverage = Number(period.reservedCoverage) || 0;
      const currentConsumption = consumedCoverage + reservedCoverage;
      const projectedConsumption =
        currentConsumption + estimatedCoverageToLock + fixedChargesCoverage;
      const projectedPercentage =
        initialCoverage > 0
          ? Number(((projectedConsumption / initialCoverage) * 100).toFixed(2))
          : 100;

      const alertConfig = await this.getConsumptionAlertConfig();
      const requiresApproval =
        alertConfig.enabled && projectedPercentage >= alertConfig.consumptionThresholdPercentage;

      let lockedAmount = 0;
      let claimNumber: string | null = null;
      let status: EventualityStatus = EventualityStatus.CLINIC_PROCESS;

      if (requiresApproval) {
        // Supera el umbral configurado: NO genera número de siniestro ni bloquea saldo hasta aprobación
        status = EventualityStatus.PENDING_APPROVAL;
      } else {
        // Dentro de los límites normales: bloquea saldo y genera número numérico
        if (estimatedCoverageToLock > 0) {
          await this.coveragePeriodService.lockCoverageAmount(
            period.id,
            estimatedCoverageToLock,
            manager,
          );
          lockedAmount = estimatedCoverageToLock;
        }
        const claimResult = await generateClaimNumber(manager);
        claimNumber = claimResult.claimNumber;
      }

      // 8. Crear eventualidad
      const eventuality = manager.getRepository(Eventuality).create({
        claimNumber,
        type: EventualityType.EMERGENCY,
        status,
        requiresApproval,
        personId: person.id,
        contractPersonId: cp.id,
        coveragePeriodId: period.id,
        clinicName: dto.clinicName,
        admissionDate: dto.admissionDate ? new Date(dto.admissionDate) : new Date(),
        appliedFactor,
        reservedCoverageAmount: lockedAmount,
        totalCost: estimatedCost,
        totalCoverageDeducted: lockedAmount,
        notes: dto.admissionReason || dto.notes,
        parentEventualityId: dto.parentEventualityId,
      });

      const saved = await manager.getRepository(Eventuality).save(eventuality);
      await applyFixedChargesInTx(manager, {
        eventuality: saved,
        coveragePeriodService: this.coveragePeriodService,
        preloadedCharges: fixedCharges,
        lockCoverage: !requiresApproval,
      });
      saved.person = person;
      saved.contractPerson = cp;
      saved.coveragePeriod = period;
      return saved;
    });

    if (result.requiresApproval) {
      const alertConfig = await this.getConsumptionAlertConfig();
      const remainingCoverage = Number(result.coveragePeriod?.remainingCoverage || 0);
      const admissionReason = dto.admissionReason || result.notes || 'No especificada';

      const patientName = result.person?.name ?? 'Afiliado';
      const patientIdCard = result.person?.identityCard
        ? `${result.person?.typeIdentityCard ? `${result.person.typeIdentityCard}-` : ''}${result.person.identityCard}`
        : 'N/A';

      const templateVariables: Record<string, string | number> = {
        paciente: `${patientName} (${patientIdCard})`,
        clinica: result.clinicName || 'N/A',
        razon_ingreso: admissionReason,
        cobertura_restante: `$${remainingCoverage.toFixed(2)}`,
      };

      const buttonPayloads = [`APPROVE_${result.id}`, `REJECT_${result.id}`];

      void this.sendWhatsappTemplateNotifications(
        alertConfig.notificationPhones,
        alertConfig.templateName,
        templateVariables,
        buttonPayloads,
      );
    }

    return result;
  }

  /**
   * Sube o asocia el PDF/imagen del informe médico delegando al sub-servicio clínico.
   */
  async uploadMedicalReport(
    id: string,
    dto: UploadMedicalReportDto,
    file?: Express.Multer.File,
    userId?: string,
  ): Promise<Eventuality> {
    return this.eventualityClinicalAttentionService.uploadMedicalReport(id, dto, file, userId);
  }

  /**
   * Ejecuta la extracción de datos del informe médico en segundo plano.
   */
  async extractMedicalReportInBackground(
    eventualityId: string,
    source: string | Buffer,
    mimeType?: string,
  ): Promise<void> {
    return this.eventualityClinicalAttentionService.extractMedicalReportInBackground(
      eventualityId,
      source,
      mimeType,
    );
  }

  /**
   * Consulta los datos extraídos del informe médico asociados a la eventualidad.
   */
  async getMedicalReport(id: string): Promise<EventualityMedicalReport> {
    const eventuality = await this.eventualityRepo.findOne({ where: { id } });
    if (!eventuality) {
      throw new NotFoundException(`Eventualidad con ID "${id}" no encontrada.`);
    }

    const report = await this.medicalReportRepo.findOne({
      where: { eventualityId: id },
    });

    if (!report) {
      throw new NotFoundException(
        `No existe información de informe médico registrada para la eventualidad "${id}".`,
      );
    }

    return report;
  }

  /**
   * Permite editar o completar manualmente los datos del informe médico delegando al sub-servicio.
   */
  async updateMedicalReportData(
    id: string,
    dto: UpdateMedicalReportDataDto,
    userId?: string,
  ): Promise<EventualityMedicalReport> {
    return this.eventualityClinicalAttentionService.updateMedicalReportData(id, dto, userId);
  }

  /**
   * Procesa la hoja de consumo (PDF/Imagen) con IA (OpenRouter Vision),
   * extrae los insumos en las 3 áreas y ajusta el saldo bloqueado provisionalmente.
   */
  async processConsumptionFile(
    id: string,
    file: Express.Multer.File,
    options?: UploadConsumptionSheetDto,
  ): Promise<{
    eventuality: Eventuality;
    extractedItems: EventualityExtractionDetail[];
    totals: {
      detectedCurrency?: 'USD' | 'Bs';
      exchangeRateDate?: string | null;
      appliedExchangeRate?: number | null;
      medicamentos: number;
      materiales: number;
      servicios: number;
      totalCosto: number;
      totalCostoBs?: number | null;
      totalCoberturaEstimada: number;
      coveredAmount?: number;
      patientExcessAmount?: number;
      consumptionPercentage?: number;
      semaphore?: 'GREEN' | 'YELLOW' | 'RED';
    };
  }> {
    const eventuality = await this.eventualityRepo.findOne({
      where: { id },
      relations: ['coveragePeriod', 'person'],
    });

    if (!eventuality) {
      throw new NotFoundException(`Eventualidad con ID "${id}" no encontrada.`);
    }

    if (
      eventuality.status !== EventualityStatus.WAITING_INVOICE &&
      eventuality.status !== EventualityStatus.UNDER_ADMIN_REVIEW &&
      eventuality.status !== EventualityStatus.CLINIC_PROCESS &&
      eventuality.status !== EventualityStatus.SCHEDULED
    ) {
      throw new BadRequestException(
        `No se puede procesar hoja de consumo en estado ${eventuality.status}.`,
      );
    }

    // 1. Subir archivo a S3
    const consumptionPdfUrl = await this.awsService.uploadFile(
      file,
      'consumption-sheets',
      `consumption-${eventuality.claimNumber}-${Date.now()}`,
    );

    // 2. Extraer ítems con IA (con fallback seguro si el OCR falla)
    let ocrResult: ExtractedConsumptionSheetResult = {
      currency: 'USD',
      exchangeRate: null,
      items: [],
      totalMedicamentos: 0,
      totalMateriales: 0,
      totalServicios: 0,
      totalGeneral: 0,
    };
    let ocrSucceeded = false;

    try {
      ocrResult = await this.eventualityOcrService.extractConsumptionItems(
        file.buffer,
        file.mimetype,
      );
      ocrSucceeded = true;
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `No se pudo extraer consumo por IA para eventualidad ${id} (se guarda el archivo y se permite carga manual): ${errMsg}`,
      );
    }

    // 2.1 Si la hoja de consumo viene en Bolívares (Bs), conservar precios en Bs y convertir a USD usando tasa BCV
    let appliedExchangeRate: number | null = null;
    let resolvedExchangeRateDate: string | null = null;
    let totalCostoBs: number | null = null;

    type ItemWithBs = ExtractedConsumptionSheetResult['items'][number] & {
      unitCostBs?: number | null;
      totalCostBs?: number | null;
    };
    let processedItems: ItemWithBs[] = ocrResult.items.map((it) => ({
      ...it,
      unitCostBs: null,
      totalCostBs: null,
    }));

    if (ocrSucceeded && ocrResult.currency === 'Bs') {
      const referenceDate =
        eventuality.dischargeDate ?? eventuality.admissionDate ?? getCaracasTodayJSDate();
      const rateRecord =
        (await this.exchangeRateService.getLatestExchangeRateOnOrBefore(referenceDate)) ??
        (await this.exchangeRateService.getLatestExchangeRateOnOrBefore(getCaracasTodayJSDate()));

      const dbRate = rateRecord?.rateUsd ? Number(rateRecord.rateUsd) : null;
      const effectiveRate =
        dbRate && Number.isFinite(dbRate) && dbRate > 0
          ? dbRate
          : ocrResult.exchangeRate && ocrResult.exchangeRate > 0
            ? ocrResult.exchangeRate
            : null;

      resolvedExchangeRateDate = formatToISODateString(rateRecord?.date ?? referenceDate);

      totalCostoBs = Number(
        ocrResult.items.reduce((sum, i) => sum + Number(i.totalCost || 0), 0).toFixed(2),
      );

      if (!effectiveRate || effectiveRate <= 0) {
        throw new BadRequestException(
          `La hoja de consumo está expresada en Bolívares (Bs), pero no se encontró una tasa de cambio BCV registrada para la fecha "${resolvedExchangeRateDate || 'de atención'}" ni en el documento. Registre la tasa oficial antes de procesar el consumo.`,
        );
      }

      appliedExchangeRate = effectiveRate;
      this.logger.log(
        `Hoja de consumo detectada en Bs para eventualidad ${id}. Convirtiendo a USD con tasa BCV: ${effectiveRate} (fecha: ${resolvedExchangeRateDate})`,
      );

      processedItems = ocrResult.items.map((it) => {
        const unitBs = Number(Number(it.unitCost).toFixed(2));
        const totalBs = Number(Number(it.totalCost).toFixed(2));
        const unitUsd = Number((unitBs / effectiveRate).toFixed(2));
        const totalUsd = Number((totalBs / effectiveRate).toFixed(2));
        return {
          ...it,
          unitCostBs: unitBs,
          totalCostBs: totalBs,
          unitCost: unitUsd,
          totalCost: totalUsd,
        };
      });

      const totalMedUsd = processedItems
        .filter((i) => i.category === ConsumptionCategory.MEDICAMENTO)
        .reduce((sum, i) => sum + i.totalCost, 0);
      const totalMatUsd = processedItems
        .filter((i) => i.category === ConsumptionCategory.MATERIAL)
        .reduce((sum, i) => sum + i.totalCost, 0);
      const totalServUsd = processedItems
        .filter((i) => i.category === ConsumptionCategory.SERVICIO)
        .reduce((sum, i) => sum + i.totalCost, 0);

      ocrResult.totalMedicamentos = Number(totalMedUsd.toFixed(2));
      ocrResult.totalMateriales = Number(totalMatUsd.toFixed(2));
      ocrResult.totalServicios = Number(totalServUsd.toFixed(2));
      ocrResult.totalGeneral = Number((totalMedUsd + totalMatUsd + totalServUsd).toFixed(2));
    }

    // 3. Persistir ítems y ajustar saldo bloqueado en transacción
    const mode =
      options?.mode ||
      (eventuality.type === EventualityType.HOSPITALIZATION ? 'APPEND' : 'REPLACE');
    const cutoffDate = options?.cutoffDate || resolvedExchangeRateDate || null;

    let calcCoveredAmount = 0;
    let calcPatientExcess = 0;
    let calcPercentage = 0;
    let calcSemaphore: 'GREEN' | 'YELLOW' | 'RED' = 'GREEN';

    const txResult = await this.dataSource.transaction(async (manager: EntityManager) => {
      const detailRepo = manager.getRepository(EventualityExtractionDetail);

      let savedDetails: EventualityExtractionDetail[] = [];
      let allItems: EventualityExtractionDetail[] = [];

      if (ocrSucceeded) {
        if (mode === 'REPLACE') {
          const existingDetails = await detailRepo.find({
            where: { eventualityId: eventuality.id },
          });
          const { replaceableOcrIds } = partitionConsumptionItemsForOcrReplace(existingDetails);
          if (replaceableOcrIds.length > 0) {
            await detailRepo.delete({ id: In(replaceableOcrIds) });
          }
        }

        const newPayloads = buildOcrExtractionDetailPayloads(
          eventuality.id,
          processedItems,
          Number(eventuality.appliedFactor),
          cutoffDate,
          consumptionPdfUrl,
        );
        savedDetails =
          newPayloads.length > 0
            ? await detailRepo.save(newPayloads.map((payload) => detailRepo.create(payload)))
            : [];

        const reloadedItems = await detailRepo.find({
          where: { eventualityId: eventuality.id },
          relations: { inventoryVariant: { product: true } },
        });
        allItems = reloadedItems.length > 0 ? reloadedItems : savedDetails;
        const { totalCostBase, newEstimatedCoverage } = computeMergedConsumptionTotals(
          allItems,
          Number(eventuality.appliedFactor),
        );

        // Ajustar saldo con tope (sin bloquear con excepción si excede)
        const oldLocked = Number(eventuality.reservedCoverageAmount || 0);
        const {
          period: updatedPeriod,
          actualLockedAmount,
          excessAmount,
        } = await this.coveragePeriodService.updateLockedCoverageWithCap(
          eventuality.coveragePeriodId,
          oldLocked,
          newEstimatedCoverage,
          manager,
        );

        const alertConfig = await this.getConsumptionAlertConfig();
        const otherReserved = Math.max(
          0,
          Number(updatedPeriod.reservedCoverage || 0) - actualLockedAmount,
        );
        const capResult = calculateCoverageCapAndExcess({
          initialCoverage: Number(updatedPeriod.initialCoverage || 0),
          consumedCoverage: Number(updatedPeriod.consumedCoverage || 0),
          otherReservedCoverage: otherReserved,
          requiredCoverageWithFactor: newEstimatedCoverage,
          alertThresholdPercentage: alertConfig.consumptionThresholdPercentage,
        });

        calcCoveredAmount = actualLockedAmount;
        calcPatientExcess = excessAmount;
        calcPercentage = capResult.consumptionPercentage;
        calcSemaphore = capResult.semaphore;

        eventuality.consumptionCurrency = ocrResult.currency;
        eventuality.exchangeRateDate = resolvedExchangeRateDate;
        eventuality.appliedExchangeRate = appliedExchangeRate;
        eventuality.totalCost = totalCostBase;
        eventuality.totalCoverageDeducted = actualLockedAmount;
        eventuality.reservedCoverageAmount = actualLockedAmount;

        if (capResult.shouldTriggerAlert) {
          const patientName = eventuality.person?.name || 'Afiliado';
          const alertMsg =
            `⚠️ ALERTA DE COBERTURA - ${eventuality.type === EventualityType.HOSPITALIZATION ? 'HOSPITALIZACIÓN' : 'SINIESTRO'}\n` +
            `El consumo asistencial acumulado ha alcanzado el ${capResult.consumptionPercentage}% de la póliza.\n\n` +
            `• Nro: ${eventuality.claimNumber || 'Sin número'}\n` +
            `• Paciente: ${patientName}\n` +
            `• Consumo Requerido: $${newEstimatedCoverage.toFixed(2)}\n` +
            `• Cubierto por SIRCA: $${actualLockedAmount.toFixed(2)}\n` +
            (excessAmount > 0
              ? `• Excedente a Cargo del Paciente: $${excessAmount.toFixed(2)}\n`
              : '') +
            `• Saldo Restante en Póliza: $${Number(updatedPeriod.remainingCoverage || 0).toFixed(2)}`;

          void this.sendWhatsappNotifications(alertConfig.notificationPhones, alertMsg);
        }
      }

      eventuality.consumptionPdfUrl = consumptionPdfUrl;
      // En hospitalización, mientras esté en proceso clínico, se mantiene en CLINIC_PROCESS
      if (
        eventuality.type !== EventualityType.HOSPITALIZATION ||
        eventuality.status !== EventualityStatus.CLINIC_PROCESS
      ) {
        eventuality.status = EventualityStatus.UNDER_ADMIN_REVIEW;
      }

      const updatedEventuality = await manager.getRepository(Eventuality).save(eventuality);

      return {
        eventuality: updatedEventuality,
        extractedItems: savedDetails,
        allItems: allItems.length > 0 ? allItems : savedDetails,
        totals: {
          detectedCurrency: ocrResult.currency,
          exchangeRateDate: resolvedExchangeRateDate,
          appliedExchangeRate,
          medicamentos: ocrResult.totalMedicamentos,
          materiales: ocrResult.totalMateriales,
          servicios: ocrResult.totalServicios,
          totalCosto: Number(updatedEventuality.totalCost || 0),
          totalCostoBs,
          totalCoberturaEstimada: Number(updatedEventuality.totalCoverageDeducted || 0),
          coveredAmount: calcCoveredAmount,
          patientExcessAmount: calcPatientExcess,
          consumptionPercentage: calcPercentage,
          semaphore: calcSemaphore,
        },
      };
    });

    return txResult;
  }

  /**
   * Obtiene la lista de insumos extraídos por IA para revisión administrativa.
   */
  async getExtractionDetails(id: string): Promise<{
    eventualityId: string;
    consumptionCurrency: 'USD' | 'Bs';
    exchangeRateDate: string | Date | null;
    appliedExchangeRate: number | null;
    items: EventualityExtractionDetail[];
    subtotals: {
      medicamentos: number;
      materiales: number;
      servicios: number;
      totalCosto: number;
      totalCostoBs: number | null;
      totalCoberturaConFactor: number;
      coveredAmount: number;
      patientExcessAmount: number;
      consumptionPercentage: number;
      semaphore: 'GREEN' | 'YELLOW' | 'RED';
    };
  }> {
    const eventuality = await this.eventualityRepo.findOne({
      where: { id },
      relations: ['coveragePeriod'],
    });
    if (!eventuality) {
      throw new NotFoundException(`Eventualidad con ID "${id}" no encontrada.`);
    }

    const items = await this.extractionDetailRepo.find({
      where: { eventualityId: id },
      order: { category: 'ASC', createdAt: 'ASC' },
    });

    const activeItems = items.filter((i) => i.status !== ExtractionStatus.REMOVED);

    const med = activeItems
      .filter((i) => i.category === ConsumptionCategory.MEDICAMENTO)
      .reduce((sum, i) => sum + Number(i.totalCost), 0);

    const mat = activeItems
      .filter((i) => i.category === ConsumptionCategory.MATERIAL)
      .reduce((sum, i) => sum + Number(i.totalCost), 0);

    const serv = activeItems
      .filter((i) => i.category === ConsumptionCategory.SERVICIO)
      .reduce((sum, i) => sum + Number(i.totalCost), 0);

    const hasBsItems = activeItems.some(
      (i) => i.totalCostBs !== null && i.totalCostBs !== undefined,
    );
    const totalCostoBs = hasBsItems
      ? Number(activeItems.reduce((sum, i) => sum + Number(i.totalCostBs || 0), 0).toFixed(2))
      : null;

    const totalCosto = Number((med + mat + serv).toFixed(2));
    const totalCob = Number((totalCosto * Number(eventuality.appliedFactor)).toFixed(2));

    const alertConfig = await this.getConsumptionAlertConfig();
    const period = eventuality.coveragePeriod;
    const currentReserved = Number(eventuality.reservedCoverageAmount || 0);
    const otherReserved = Math.max(0, Number(period?.reservedCoverage || 0) - currentReserved);

    const capEval = calculateCoverageCapAndExcess({
      initialCoverage: Number(period?.initialCoverage || 0),
      consumedCoverage: Number(period?.consumedCoverage || 0),
      otherReservedCoverage: otherReserved,
      requiredCoverageWithFactor: totalCob,
      alertThresholdPercentage: alertConfig.consumptionThresholdPercentage,
    });

    return {
      eventualityId: id,
      consumptionCurrency: (eventuality.consumptionCurrency as 'USD' | 'Bs') || 'USD',
      exchangeRateDate: eventuality.exchangeRateDate ?? null,
      appliedExchangeRate: eventuality.appliedExchangeRate ?? null,
      items,
      subtotals: {
        medicamentos: Number(med.toFixed(2)),
        materiales: Number(mat.toFixed(2)),
        servicios: Number(serv.toFixed(2)),
        totalCosto,
        totalCostoBs,
        totalCoberturaConFactor: totalCob,
        coveredAmount: capEval.effectiveLockedAmount,
        patientExcessAmount: capEval.patientExcessAmount,
        consumptionPercentage: capEval.consumptionPercentage,
        semaphore: capEval.semaphore,
      },
    };
  }

  /**
   * Actualiza insumos de hoja de consumo delegando al sub-servicio de finalización.
   */
  async updateExtractionDetails(id: string, dto: UpdateExtractionDetailsDto): Promise<Eventuality> {
    return this.eventualityFinalizationService.updateExtractionDetails(id, dto);
  }

  /**
   * Cambia la fecha de la tasa de cambio BCV utilizada en una eventualidad y recalcula
   * todos los precios en USD y cobertura de los insumos a partir de sus montos en Bolívares (Bs).
   */
  async recalculateConsumptionByDate(id: string, exchangeRateDate: string) {
    const rateRecord =
      await this.exchangeRateService.getLatestExchangeRateOnOrBefore(exchangeRateDate);

    if (!rateRecord || !rateRecord.rateUsd || Number(rateRecord.rateUsd) <= 0) {
      throw new BadRequestException(
        `No se encontró una tasa de cambio BCV disponible para la fecha "${exchangeRateDate}".`,
      );
    }

    const newRate = Number(rateRecord.rateUsd);
    const resolvedDateStr = formatToISODateString(rateRecord.date ?? exchangeRateDate);

    await this.dataSource.transaction(async (manager: EntityManager) => {
      const eventuality = await manager.getRepository(Eventuality).findOne({
        where: { id },
      });

      if (!eventuality) {
        throw new NotFoundException(`Eventualidad con ID "${id}" no encontrada.`);
      }

      if (
        eventuality.status !== EventualityStatus.UNDER_ADMIN_REVIEW &&
        eventuality.status !== EventualityStatus.WAITING_INVOICE &&
        eventuality.status !== EventualityStatus.CLINIC_PROCESS
      ) {
        throw new BadRequestException(
          `No se puede recalcular la hoja de consumo en estado ${eventuality.status}.`,
        );
      }

      const detailRepo = manager.getRepository(EventualityExtractionDetail);
      const items = await detailRepo.find({
        where: { eventualityId: id },
        order: { category: 'ASC', createdAt: 'ASC' },
      });

      const oldRate =
        eventuality.appliedExchangeRate && Number(eventuality.appliedExchangeRate) > 0
          ? Number(eventuality.appliedExchangeRate)
          : null;

      let newTotalCost = 0;

      for (const item of items) {
        const unitBs =
          item.unitCostBs !== null && item.unitCostBs !== undefined
            ? Number(item.unitCostBs)
            : oldRate
              ? Number((Number(item.unitCost) * oldRate).toFixed(2))
              : Number(item.unitCost);

        const totalBs =
          item.totalCostBs !== null && item.totalCostBs !== undefined
            ? Number(item.totalCostBs)
            : Number((unitBs * item.quantity).toFixed(2));

        const unitUsd = Number((unitBs / newRate).toFixed(2));
        const totalUsd = Number((totalBs / newRate).toFixed(2));
        const salePrice = Number((totalUsd * Number(eventuality.appliedFactor)).toFixed(2));

        item.unitCostBs = unitBs;
        item.totalCostBs = totalBs;
        item.unitCost = unitUsd;
        item.totalCost = totalUsd;
        item.calculatedSalePrice = salePrice;

        if (item.status !== ExtractionStatus.REMOVED) {
          newTotalCost += totalUsd;
        }
      }

      if (items.length > 0) {
        await detailRepo.save(items);
      }

      newTotalCost = Number(newTotalCost.toFixed(2));
      const newCoverageDeducted = Number(
        (newTotalCost * Number(eventuality.appliedFactor)).toFixed(2),
      );

      const oldLocked = Number(eventuality.reservedCoverageAmount);
      await this.coveragePeriodService.updateLockedCoverageAmount(
        eventuality.coveragePeriodId,
        oldLocked,
        newCoverageDeducted,
        manager,
      );

      eventuality.consumptionCurrency = 'Bs';
      eventuality.exchangeRateDate = resolvedDateStr;
      eventuality.appliedExchangeRate = newRate;
      eventuality.totalCost = newTotalCost;
      eventuality.totalCoverageDeducted = newCoverageDeducted;
      eventuality.reservedCoverageAmount = newCoverageDeducted;

      await manager.getRepository(Eventuality).save(eventuality);
    });

    return this.getExtractionDetails(id);
  }

  /**
   * Sube y procesa una factura fiscal de proveedor con OCR/IA, devolviendo la URL del archivo
   * y los datos fiscales extraídos para autocompletar el formulario de registro.
   */
  async extractProviderInvoice(
    id: string,
    file: Express.Multer.File,
  ): Promise<{ fileUrl: string; extractedData: ExtractedProviderInvoiceResult }> {
    const eventuality = await this.eventualityRepo.findOne({ where: { id } });
    if (!eventuality) {
      throw new NotFoundException(`Eventualidad con ID "${id}" no encontrada.`);
    }

    const uploadedUrl = await this.awsService.uploadFile(
      file,
      'provider-invoices',
      `invoice-${eventuality.claimNumber}-${Date.now()}`,
    );

    const extractedData = await this.eventualityOcrService.extractProviderInvoiceData(
      file.buffer,
      file.mimetype,
    );

    return {
      fileUrl: uploadedUrl,
      extractedData,
    };
  }

  /**
   * Asocia una factura fiscal de proveedor a la eventualidad.
   */
  async addProviderInvoice(
    id: string,
    dto: AddProviderInvoiceDto,
  ): Promise<EventualityProviderInvoice> {
    const eventuality = await this.eventualityRepo.findOne({ where: { id } });
    if (!eventuality) {
      throw new NotFoundException(`Eventualidad con ID "${id}" no encontrada.`);
    }

    const invoice = this.invoiceRepo.create({
      eventualityId: id,
      providerName: dto.providerName,
      providerRif: dto.providerRif,
      invoiceNumber: dto.invoiceNumber,
      controlNumber: dto.controlNumber,
      invoiceDate: new Date(dto.invoiceDate),
      invoicePdfUrl: dto.invoicePdfUrl,
      subtotalAmount: dto.subtotalAmount,
      taxAmount: dto.taxAmount || 0,
      totalAmount: dto.totalAmount,
      notes: dto.notes,
    });

    return this.invoiceRepo.save(invoice);
  }

  /**
   * Finaliza y liquida la eventualidad delegando al sub-servicio de finalización.
   */
  async finalizeEmergency(id: string): Promise<Eventuality> {
    return this.eventualityFinalizationService.finalizeEmergency(id);
  }

  /**
   * Consulta una eventualidad con todo su detalle de relaciones.
   */
  async findOne(id: string): Promise<Eventuality> {
    const eventuality = await this.eventualityRepo.findOne({
      where: { id },
      relations: EVENTUALITY_CLINICAL_RELATIONS,
    });

    if (!eventuality) {
      throw new NotFoundException(`Eventualidad con ID "${id}" no encontrada.`);
    }

    return eventuality;
  }

  /**
   * Listado paginado de eventualidades con filtros.
   */
  async findAll(query: FindEventualitiesDto): Promise<PaginatedResult<Eventuality>> {
    const qb = this.eventualityRepo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.person', 'p')
      .leftJoinAndSelect('e.contractPerson', 'cp')
      .leftJoinAndSelect('cp.contract', 'c')
      .leftJoinAndSelect('cp.plan', 'plan')
      .leftJoinAndSelect('e.coveragePeriod', 'ccp')
      .leftJoinAndSelect('e.medicalReport', 'emr')
      .leftJoinAndSelect('e.doctor', 'doc')
      .leftJoinAndSelect('e.parentEventuality', 'parentEvt')
      .orderBy('e.createdAt', 'DESC');

    applyEventualityListFilters(qb, query);

    const result = await paginateQueryBuilder(qb, query);
    if (query.type === EventualityType.APS && result.data.length > 0) {
      await attachPendingExternalRequestsCount(this.dataSource.manager, result.data);
    }
    return result;
  }

  /**
   * Aprueba una eventualidad que estaba en PENDING_APPROVAL.
   * Genera el nro de eventualidad numérico, bloquea la cobertura proyectada,
   * cambia el estado a CLINIC_PROCESS y notifica por WhatsApp.
   */
  async approveEmergency(id: string, user?: { userId?: string }): Promise<Eventuality> {
    const approved = await this.dataSource.transaction(async (manager: EntityManager) => {
      const evtRepo = manager.getRepository(Eventuality);
      const locked = await evtRepo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) {
        throw new NotFoundException(`Eventualidad con ID "${id}" no encontrada.`);
      }
      const eventuality =
        (await evtRepo.findOne({
          where: { id },
          relations: ['person', 'coveragePeriod'],
        })) ?? locked;

      if (eventuality.status !== EventualityStatus.PENDING_APPROVAL) {
        throw new BadRequestException(
          `La eventualidad no se encuentra pendiente de aprobación (estado actual: ${eventuality.status}).`,
        );
      }

      // Si el período de cobertura original fue cerrado (ej. por renovación de contrato anual),
      // reasociar la eventualidad al período activo vigente del afiliado
      let targetPeriod = eventuality.coveragePeriod;
      if (targetPeriod.status !== CoveragePeriodStatus.ACTIVE) {
        targetPeriod = await this.coveragePeriodService.getOrCreateActivePeriod(
          eventuality.contractPersonId,
          manager,
        );
        eventuality.coveragePeriod = targetPeriod;
        eventuality.coveragePeriodId = targetPeriod.id;
      }

      // Bloquear cobertura estimada (incluyendo cargos fijos) con tope disponible
      const estimatedCost = Number(eventuality.totalCost || 0);
      const appliedFactor = Number(eventuality.appliedFactor || 1);
      const coverageToLock = Number((estimatedCost * appliedFactor).toFixed(2));

      if (coverageToLock > 0) {
        const currentReserved = Number(eventuality.reservedCoverageAmount || 0);
        const { actualLockedAmount } = await this.coveragePeriodService.updateLockedCoverageWithCap(
          eventuality.coveragePeriodId,
          currentReserved,
          coverageToLock,
          manager,
        );
        eventuality.reservedCoverageAmount = actualLockedAmount;
        eventuality.totalCoverageDeducted = actualLockedAmount;
      }

      const claimResult = await generateClaimNumber(manager);
      eventuality.claimNumber = claimResult.claimNumber;
      const isAps = eventuality.type === EventualityType.APS;
      eventuality.status = isAps
        ? EventualityStatus.DOCTOR_QUEUE
        : EventualityStatus.CLINIC_PROCESS;
      if (isAps && !eventuality.queueNumber) {
        const adm = eventuality.admissionDate ?? new Date();
        eventuality.queueNumber = await this.eventualityQueueService.assignDailyQueueNumber(
          manager,
          adm,
        );
      }
      eventuality.approvedAt = new Date();
      eventuality.approvedBy = user?.userId ?? 'ADMIN';

      return manager.getRepository(Eventuality).save(eventuality);
    });

    if (approved.type === EventualityType.APS) {
      this.eventualityQueueService.emitQueueUpdated({
        action: 'ENQUEUED',
        eventualityId: approved.id,
        queueNumber: approved.queueNumber ?? null,
      });
    }

    const alertConfig = await this.getConsumptionAlertConfig();
    const actorPhone = extractWhatsappActorPhone(user?.userId);
    const recipients = deduplicateNotificationPhones(alertConfig.notificationPhones, actorPhone);
    const message = buildEventualityApprovalBroadcastMessage(approved);

    void this.sendWhatsappNotifications(recipients, message);

    return approved;
  }

  /**
   * Rechaza una eventualidad en PENDING_APPROVAL.
   * NO genera nro de eventualidad ni descuenta cobertura.
   * Cambia el estado a REJECTED, registra el motivo y notifica por WhatsApp.
   */
  async rejectEmergency(
    id: string,
    dto: RejectEventualityDto,
    user?: { userId?: string },
  ): Promise<Eventuality> {
    const rejected = await this.dataSource.transaction(async (manager: EntityManager) => {
      const evtRepo = manager.getRepository(Eventuality);
      const locked = await evtRepo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!locked) {
        throw new NotFoundException(`Eventualidad con ID "${id}" no encontrada.`);
      }
      const eventuality =
        (await evtRepo.findOne({
          where: { id },
          relations: ['person'],
        })) ?? locked;

      if (eventuality.status !== EventualityStatus.PENDING_APPROVAL) {
        throw new BadRequestException(
          `La eventualidad no se encuentra pendiente de aprobación (estado actual: ${eventuality.status}).`,
        );
      }

      eventuality.status = EventualityStatus.REJECTED;
      eventuality.rejectionReason =
        dto.reason || 'Rechazado por exceder umbral de cobertura sin autorización.';
      eventuality.closedAt = new Date();

      return evtRepo.save(eventuality);
    });

    const alertConfig = await this.getConsumptionAlertConfig();
    const actorPhone = extractWhatsappActorPhone(user?.userId);
    const recipients = deduplicateNotificationPhones(alertConfig.notificationPhones, actorPhone);
    const message = buildEventualityRejectionBroadcastMessage(rejected, user?.userId ?? 'ADMIN');

    void this.sendWhatsappNotifications(recipients, message);

    return rejected;
  }

  /**
   * Obtiene la configuración de alerta de consumo para siniestros.
   */
  async getConsumptionAlertConfig(): Promise<ConsumptionAlertConfigResponse> {
    const threshold = await this.systemSettingsService.getNumeric(
      'EVENTUALITY_ALERT_THRESHOLD',
      80,
    );
    const phonesStr = (await this.systemSettingsService.get('EVENTUALITY_ALERT_PHONES', '')) || '';
    const enabledStr =
      (await this.systemSettingsService.get('EVENTUALITY_ALERT_ENABLED', 'true')) || 'true';
    const templateName =
      (await this.systemSettingsService.get(
        'EVENTUALITY_ALERT_TEMPLATE',
        WHATSAPP_TEMPLATES.LOW_COVERAGE_ALERT,
      )) || WHATSAPP_TEMPLATES.LOW_COVERAGE_ALERT;

    const notificationPhones = phonesStr
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);

    return {
      consumptionThresholdPercentage: threshold,
      notificationPhones,
      enabled: enabledStr.toLowerCase() !== 'false',
      templateName,
    };
  }

  /**
   * Actualiza los parámetros de alerta de consumo para siniestros.
   */
  async updateConsumptionAlertConfig(
    dto: UpdateConsumptionAlertConfigDto,
  ): Promise<ConsumptionAlertConfigResponse> {
    await this.systemSettingsService.set(
      'EVENTUALITY_ALERT_THRESHOLD',
      String(dto.consumptionThresholdPercentage),
      'Porcentaje de cobertura consumida para requerir aprobación previa',
    );

    const phonesJoined = (dto.notificationPhones || [])
      .map((p) => p.trim())
      .filter(Boolean)
      .join(',');

    await this.systemSettingsService.set(
      'EVENTUALITY_ALERT_PHONES',
      phonesJoined,
      'Lista de teléfonos separados por coma para notificaciones WhatsApp de siniestros',
    );

    if (dto.enabled !== undefined) {
      await this.systemSettingsService.set(
        'EVENTUALITY_ALERT_ENABLED',
        String(dto.enabled),
        'Habilita o deshabilita la alerta de aprobación por consumo de siniestros',
      );
    }

    if (dto.templateName !== undefined) {
      await this.systemSettingsService.set(
        'EVENTUALITY_ALERT_TEMPLATE',
        dto.templateName.trim(),
        'Nombre de la plantilla de WhatsApp para alertas de cobertura de siniestros',
      );
    }

    return this.getConsumptionAlertConfig();
  }

  /**
   * Envía notificaciones de WhatsApp vía plantilla a una lista de números.
   * No propaga errores para no comprometer transacciones del negocio.
   */
  private async sendWhatsappTemplateNotifications(
    phones: string[],
    templateName: string,
    variables: Record<string, string | number>,
    buttonPayloads?: string[],
  ): Promise<void> {
    if (!phones || phones.length === 0) return;

    for (const rawPhone of phones) {
      const phone = normalizeWhatsappPhone(rawPhone);
      if (!phone) {
        this.logger.warn(`Número de teléfono inválido para WhatsApp: ${rawPhone}`);
        continue;
      }
      try {
        await this.metaWhatsappService.sendTemplateMessage(
          phone,
          templateName,
          variables,
          undefined,
          undefined,
          buttonPayloads,
        );
        this.logger.log(`Plantilla WhatsApp "${templateName}" enviada con éxito a ${phone}`);
      } catch (error) {
        this.logger.error(
          `Error enviando plantilla WhatsApp "${templateName}" a ${phone}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  /**
   * Envía notificaciones de WhatsApp a una lista de números.
   * No propaga errores para no comprometer transacciones del negocio.
   */
  private async sendWhatsappNotifications(phones: string[], text: string): Promise<void> {
    if (!phones || phones.length === 0) return;

    const uniquePhones = deduplicateNotificationPhones(phones);
    for (const phone of uniquePhones) {
      try {
        await this.metaWhatsappService.sendMessage(phone, text);
        this.logger.log(`Notificación WhatsApp enviada con éxito a ${phone}`);
      } catch (error) {
        this.logger.error(
          `Error enviando notificación WhatsApp a ${phone}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  /**
   * Crea una eventualidad de tipo APS (Atención Primaria en Salud).
   * Se inicia en estado DOCTOR_QUEUE para atención médica.
   */
  async createAps(dto: CreateApsDto): Promise<Eventuality> {
    const created = await this.dataSource.transaction(async (manager: EntityManager) => {
      const person = await manager.getRepository(Person).findOne({ where: { id: dto.personId } });
      if (!person) {
        throw new NotFoundException(`Persona con ID "${dto.personId}" no encontrada.`);
      }

      const cp = await manager.getRepository(ContractPerson).findOne({
        where: { id: dto.contractPersonId },
        relations: ['contract', 'plan', 'person', 'person.plan'],
      });
      if (!cp) {
        throw new NotFoundException(`Afiliación con ID "${dto.contractPersonId}" no encontrada.`);
      }

      if (cp.person?.id !== person.id) {
        throw new BadRequestException(
          'La afiliación contractual no corresponde a la persona indicada.',
        );
      }

      const contract = cp.contract;
      if (!contract) {
        throw new BadRequestException('La afiliación no tiene un contrato asociado.');
      }

      if (contract.status !== ContractStatus.ACTIVE) {
        throw new BadRequestException(
          `El contrato "${contract.code}" no se encuentra activo (estado: ${contract.status}). No se pueden aperturar eventualidades.`,
        );
      }

      const isInternalStaff = Boolean(contract.isInternalStaff);
      const period = await this.coveragePeriodService.getOrCreateActivePeriod(cp.id, manager);
      if (!isInternalStaff && Number(period.remainingCoverage) <= 0) {
        throw new BadRequestException(
          'El afiliado no posee cobertura disponible en su período anual vigente ($0.00 restante).',
        );
      }

      let doctorId: string | null = null;
      if (dto.doctorId) {
        const doctor = await manager.getRepository(Doctor).findOne({ where: { id: dto.doctorId } });
        if (doctor) doctorId = doctor.id;
      }

      const srvId = dto.medicalServiceId ?? null;
      const validatedService = srvId
        ? await assertServiceCoveredForAffiliation(manager, cp, srvId)
        : null;
      const freqResult = srvId
        ? await this.serviceFrequencyService.assertWithinFrequencyLimit({
            em: manager,
            contractPerson: cp,
            coveragePeriodId: period.id,
            eventualityType: EventualityType.APS,
            medicalServiceIds: [srvId],
            overrideFrequencyLimit: dto.overrideFrequencyLimit,
            frequencyOverrideReason: dto.frequencyOverrideReason,
          })
        : { overrideNote: null };

      const effectivePlan = cp.plan ?? cp.person?.plan;
      const planFactor = effectivePlan?.profitFactor ? Number(effectivePlan.profitFactor) : null;
      const globalFactor = await this.systemSettingsService.getNumeric(
        'DEFAULT_SERVICE_PRICE_FACTOR',
        2.0,
      );
      const appliedFactor = planFactor ?? globalFactor;

      const fixedCharges = await loadActiveFixedChargesInTx(manager, EventualityType.APS);
      const fixedChargesCoverage = Number(
        (summarizeFixedChargesCost(fixedCharges) * appliedFactor).toFixed(2),
      );
      const estimatedCost =
        dto.estimatedCost !== undefined
          ? Number(dto.estimatedCost)
          : validatedService && Number(validatedService.cost) > 0
            ? Number(validatedService.cost)
            : 0;
      const estimatedCoverageToLock = Number((estimatedCost * appliedFactor).toFixed(2));

      let lockedAmount = 0;
      let claimNumber: string | null = null;
      let status: EventualityStatus = EventualityStatus.DOCTOR_QUEUE;

      const alertConfig = await this.getConsumptionAlertConfig();
      const initialCoverage = Number(period.initialCoverage) || 0;
      const consumedCoverage = Number(period.consumedCoverage) || 0;
      const reservedCoverage = Number(period.reservedCoverage) || 0;
      const projectedPercentage =
        initialCoverage > 0
          ? Number(
              (
                ((consumedCoverage +
                  reservedCoverage +
                  estimatedCoverageToLock +
                  fixedChargesCoverage) /
                  initialCoverage) *
                100
              ).toFixed(2),
            )
          : 100;

      const requiresApproval =
        !isInternalStaff &&
        alertConfig.enabled &&
        projectedPercentage >= alertConfig.consumptionThresholdPercentage;
      if (requiresApproval) {
        status = EventualityStatus.PENDING_APPROVAL;
      } else {
        if (
          estimatedCoverageToLock > 0 &&
          (!isInternalStaff || Number(period.remainingCoverage) >= estimatedCoverageToLock)
        ) {
          await this.coveragePeriodService.lockCoverageAmount(
            period.id,
            estimatedCoverageToLock,
            manager,
          );
          lockedAmount = estimatedCoverageToLock;
        }
        const claimResult = await generateClaimNumber(manager);
        claimNumber = claimResult.claimNumber;
      }

      const admissionDate = dto.admissionDate ? new Date(dto.admissionDate) : new Date();
      const queueNumber =
        status === EventualityStatus.DOCTOR_QUEUE
          ? await this.eventualityQueueService.assignDailyQueueNumber(manager, admissionDate)
          : null;

      const eventuality = manager.getRepository(Eventuality).create({
        claimNumber,
        queueNumber,
        type: EventualityType.APS,
        status,
        requiresApproval,
        personId: person.id,
        contractPersonId: cp.id,
        coveragePeriodId: period.id,
        clinicName: dto.clinicName || 'Centro Médico SIRCA',
        admissionDate,
        appliedFactor,
        reservedCoverageAmount: lockedAmount,
        totalCost: estimatedCost,
        totalCoverageDeducted: lockedAmount,
        notes: [dto.notes, freqResult.overrideNote].filter(Boolean).join('\n') || undefined,
        parentEventualityId: dto.parentEventualityId || null,
        doctorId,
        medicalServiceId: validatedService?.id ?? srvId ?? null,
      });

      const saved = await manager.getRepository(Eventuality).save(eventuality);
      await createApsDraftMedicalReport(manager, saved, doctorId);
      await applyFixedChargesInTx(manager, {
        eventuality: saved,
        coveragePeriodService: this.coveragePeriodService,
        preloadedCharges: fixedCharges,
        lockCoverage: !requiresApproval,
      });

      saved.person = person;
      saved.contractPerson = cp;
      saved.coveragePeriod = period;
      return saved;
    });

    if (created.status === EventualityStatus.DOCTOR_QUEUE) {
      this.eventualityQueueService.emitQueueUpdated({
        action: 'ENQUEUED',
        eventualityId: created.id,
        queueNumber: created.queueNumber ?? null,
      });
    }
    return created;
  }

  /**
   * Crea una eventualidad derivada delegando al sub-servicio de estudios/derivaciones.
   */
  async createFromRequests(dto: CreateFromRequestsDto): Promise<Eventuality> {
    return this.eventualityStudyService.createFromRequests(dto);
  }

  /**
   * Crea una eventualidad general delegando al sub-servicio de estudios/admisión.
   */
  async createGeneralEventuality(dto: CreateGeneralEventualityDto): Promise<Eventuality> {
    return this.eventualityStudyService.createGeneralEventuality(dto);
  }

  /**
   * Obtiene estadísticas para el Dashboard del Médico.
   */
  async getDoctorDashboardStats(userId: string) {
    const user = await this.dataSource.getRepository(User).findOne({ where: { id: userId } });
    const doctorId = user?.doctorId || null;

    // Pacientes en cola APS
    const pendingInQueueCount = await this.eventualityRepo.count({
      where: {
        type: EventualityType.APS,
        status: EventualityStatus.DOCTOR_QUEUE,
      },
    });

    // Asignados específicamente a este médico en cola
    const assignedToMeCount = doctorId
      ? await this.eventualityRepo.count({
          where: {
            type: EventualityType.APS,
            status: EventualityStatus.DOCTOR_QUEUE,
            doctorId,
          },
        })
      : 0;

    // Atendidos hoy por este médico
    const todayStr = getCaracasTodayJSDate();
    const todayStart = new Date(todayStr);
    todayStart.setHours(0, 0, 0, 0);

    const attendedTodayCount = doctorId
      ? await this.eventualityRepo
          .createQueryBuilder('e')
          .where('e.type = :type', { type: EventualityType.APS })
          .andWhere('e.doctorId = :doctorId', { doctorId })
          .andWhere('e.dischargeDate >= :todayStart', { todayStart })
          .getCount()
      : 0;

    // Total histórico atendidos
    const attendedTotalCount = doctorId
      ? await this.eventualityRepo
          .createQueryBuilder('e')
          .where('e.type = :type', { type: EventualityType.APS })
          .andWhere('e.doctorId = :doctorId', { doctorId })
          .andWhere('e.status != :queueStatus', { queueStatus: EventualityStatus.DOCTOR_QUEUE })
          .getCount()
      : 0;

    return {
      pendingInQueueCount,
      assignedToMeCount,
      attendedTodayCount,
      attendedTotalCount,
    };
  }

  /**
   * Obtiene la cola o el historial de pacientes para el médico.
   */
  async getDoctorQueue(
    userId: string,
    filter: 'QUEUE' | 'ATTENDED' = 'QUEUE',
    page = 1,
    limit = 20,
  ) {
    const user = await this.dataSource.getRepository(User).findOne({
      where: { id: userId },
      relations: { doctor: true, role: { permissions: true } },
    });
    const permissions = user?.role?.permissions?.map((p) => p.name) || [];
    const isAuditor =
      Boolean(user?.doctor?.isMedicalAuditor) ||
      (permissions.includes('audit:medical') && !permissions.includes('attend:aps'));
    const doctorId = user?.doctorId || null;

    const qb = this.eventualityRepo
      .createQueryBuilder('e')
      .leftJoinAndSelect('e.person', 'p')
      .leftJoinAndSelect('e.contractPerson', 'cp')
      .leftJoinAndSelect('cp.contract', 'c')
      .leftJoinAndSelect('cp.plan', 'plan')
      .leftJoinAndSelect('e.medicalReport', 'mr')
      .leftJoinAndSelect('e.doctor', 'doc')
      .where('e.type = :type', { type: EventualityType.APS });

    if (filter === 'QUEUE') {
      qb.andWhere('e.status = :status', { status: EventualityStatus.DOCTOR_QUEUE });
      if (doctorId) {
        // Primero sus pacientes ya llamados (en consulta), luego la cola en estricto orden FIFO efectivo
        qb.addSelect(
          'CASE WHEN e.doctorId = :doctorId AND e.calledAt IS NOT NULL THEN 0 ELSE 1 END',
          'doc_prio',
        )
          .addSelect('COALESCE(e.queueSortAt, e.admissionDate, e.createdAt)', 'fifo_order')
          .setParameter('doctorId', doctorId)
          .orderBy('doc_prio', 'ASC')
          .addOrderBy('fifo_order', 'ASC')
          .addOrderBy('e.createdAt', 'ASC');
      } else {
        qb.addSelect('COALESCE(e.queueSortAt, e.admissionDate, e.createdAt)', 'fifo_order')
          .orderBy('fifo_order', 'ASC')
          .addOrderBy('e.createdAt', 'ASC');
      }
    } else {
      qb.andWhere('e.status != :status', { status: EventualityStatus.DOCTOR_QUEUE });
      if (doctorId && !isAuditor) {
        qb.andWhere('e.doctorId = :doctorId', { doctorId });
      }
      qb.orderBy('e.dischargeDate', 'DESC').addOrderBy('e.updatedAt', 'DESC');
    }

    const skip = (Math.max(1, page) - 1) * limit;
    qb.skip(skip).take(limit);

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Asigna un paciente de la cola general al médico que lo toma delegando al servicio de cola.
   */
  async claimPatient(eventualityId: string, userId: string): Promise<Eventuality> {
    return this.eventualityQueueService.claimPatient(eventualityId, userId);
  }

  /**
   * Guarda o completa la evaluación médica APS/CONSULTATION delegando al sub-servicio clínico.
   */
  async saveApsConsultation(
    eventualityId: string,
    dto: SaveApsConsultationDto,
    userId: string,
  ): Promise<Eventuality> {
    const saved = await this.eventualityClinicalAttentionService.saveApsConsultation(
      eventualityId,
      dto,
      userId,
    );
    if (dto.completeConsultation && saved.type === EventualityType.APS) {
      this.eventualityQueueService.emitQueueUpdated({
        action: 'ATTENDED',
        eventualityId: saved.id,
        queueNumber: saved.queueNumber ?? null,
      });
    }
    return saved;
  }

  /**
   * Consulta las solicitudes médicas generadas.
   */
  async getServiceRequests(dto: FindServiceRequestsDto) {
    const page = dto.page ? parseInt(dto.page, 10) : 1;
    const limit = dto.limit ? parseInt(dto.limit, 10) : 20;
    const skip = (page - 1) * limit;

    const qb = this.serviceRequestRepo
      .createQueryBuilder('sr')
      .leftJoinAndSelect('sr.person', 'p')
      .leftJoinAndSelect('sr.doctor', 'doc')
      .leftJoinAndSelect('sr.assignedDoctor', 'assignedDoc')
      .leftJoinAndSelect('sr.eventuality', 'evt')
      .leftJoinAndSelect('sr.childEventuality', 'childEvt')
      .leftJoinAndSelect('sr.medicalService', 'ms')
      .orderBy('sr.createdAt', 'DESC');

    if (dto.personId) qb.andWhere('sr.personId = :personId', { personId: dto.personId });
    if (dto.status) qb.andWhere('sr.status = :status', { status: dto.status });
    if (dto.requestType)
      qb.andWhere('sr.requestType = :requestType', { requestType: dto.requestType });
    if (dto.eventualityId)
      qb.andWhere('sr.eventualityId = :eventualityId', { eventualityId: dto.eventualityId });
    if (dto.excludeInternalInterconsultations) {
      applyExcludeInternalInterconsultations(qb);
    }

    if (dto.search) {
      const q = `%${dto.search.trim()}%`;
      qb.andWhere(
        '(sr.serviceName ILIKE :q OR p.name ILIKE :q OR p.identityCard ILIKE :q OR evt.claimNumber ILIKE :q)',
        { q },
      );
    }

    qb.skip(skip).take(limit);
    const [items, total] = await qb.getManyAndCount();

    return {
      items,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Cancela una solicitud médica pendiente.
   */
  async cancelServiceRequest(
    requestId: string,
    reason?: string,
  ): Promise<EventualityServiceRequest> {
    const request = await this.serviceRequestRepo.findOne({ where: { id: requestId } });
    if (!request) throw new NotFoundException(`Solicitud con ID "${requestId}" no encontrada.`);

    if (request.status !== ServiceRequestStatus.PENDING) {
      throw new BadRequestException(`Solo se pueden cancelar solicitudes en estado pendiente.`);
    }

    request.status = ServiceRequestStatus.CANCELLED;
    if (reason) {
      request.clinicalJustification =
        `${request.clinicalJustification || ''}\n[CANCELADA]: ${reason}`.trim();
    }

    return this.serviceRequestRepo.save(request);
  }
}
