import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { formatToISODateString } from '../../common/utils/date.util';
import { ContractCoveragePeriod } from '../../contracts/entities/contract-coverage-period.entity';
import { CoveragePeriodService } from '../../contracts/services/coverage-period.service';
import { ExchangeRateService } from '../../exchange-rate/services/exchange-rate.service';
import { SystemSettingsService } from '../../system-settings/system-settings.service';
import { UpdateExtractionDetailsDto } from '../dto/update-extraction-details.dto';
import { Eventuality, EventualityStatus, EventualityType } from '../entities/eventuality.entity';
import {
  EventualityExtractionDetail,
  ExtractionStatus,
} from '../entities/eventuality-extraction-detail.entity';
import { EventualityMovement } from '../entities/eventuality-movement.entity';
import { EventualityProviderInvoice } from '../entities/eventuality-provider-invoice.entity';
import { calculateCoverageCapAndExcess } from '../helpers/eventuality-hospitalization.helper';
import {
  buildMovementPayloads,
  buildUpdatedExtractionPayloads,
  sumExtractionCostsByCategory,
  summarizePreservedSircaItems,
} from '../helpers/eventuality-finalization.helper';
import { assertStudyExtractionServicesEligible } from '../helpers/study-plan-guard.helper';

const INVOICE_MANDATORY_TYPES: ReadonlySet<EventualityType> = new Set([
  EventualityType.EMERGENCY,
  EventualityType.HOSPITALIZATION,
  EventualityType.STUDY,
]);

@Injectable()
export class EventualityFinalizationService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly coveragePeriodService: CoveragePeriodService,
    private readonly exchangeRateService: ExchangeRateService,
    private readonly systemSettingsService: SystemSettingsService,
  ) {}

  /**
   * Liquida una eventualidad aplicando tope estricto de cobertura y exigiendo factura
   * fiscal de proveedor en EMERGENCY, HOSPITALIZATION y STUDY.
   */
  @Transactional()
  async finalizeEmergency(id: string): Promise<Eventuality> {
    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const eventuality = await this.loadAndValidateFinalizable(em, id);
    const items = await em.getRepository(EventualityExtractionDetail).find({
      where: { eventualityId: id },
    });
    const activeItems = items.filter((i) => i.status !== ExtractionStatus.REMOVED);
    const { medCost, matCost, servCost, totalCost } = sumExtractionCostsByCategory(activeItems);
    const factor = Number(eventuality.appliedFactor);
    const requiredCoverage = Number(((medCost + matCost + servCost) * factor).toFixed(2));
    const cappedCoverage = await this.resolveCappedCoverage(em, eventuality, requiredCoverage);

    const payloads = buildMovementPayloads(eventuality, {
      medCost,
      matCost,
      servCost,
      totalCost,
      factor,
      requiredCoverage,
      cappedCoverage,
    });
    const movementRepo = em.getRepository(EventualityMovement);
    await movementRepo.delete({ eventualityId: id });
    if (payloads.length > 0) {
      await movementRepo.save(payloads.map((p) => movementRepo.create(p)));
    }

    await this.coveragePeriodService.releaseAndDeductCoverage(
      eventuality.coveragePeriodId,
      Number(eventuality.reservedCoverageAmount || 0),
      cappedCoverage,
      em,
    );

    eventuality.totalCost = totalCost;
    eventuality.totalCoverageDeducted = cappedCoverage;
    eventuality.reservedCoverageAmount = 0.0;
    eventuality.status = EventualityStatus.CLOSED;
    eventuality.closedAt = new Date();
    return em.getRepository(Eventuality).save(eventuality);
  }

  /**
   * Actualiza los ítems de hoja de consumo preservando metadata previa, aplicando tope en
   * HOSPITALIZATION y avanzando STUDY desde SCHEDULED hacia UNDER_ADMIN_REVIEW.
   */
  @Transactional()
  async updateExtractionDetails(id: string, dto: UpdateExtractionDetailsDto): Promise<Eventuality> {
    const rateInfo = dto.exchangeRateDate
      ? await this.resolveExchangeRate(dto.exchangeRateDate)
      : null;

    const em = resolveQueryRunner(undefined, this.dataSource).manager;
    const eventuality = await em.getRepository(Eventuality).findOne({ where: { id } });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', id);

    this.assertEditableStatus(eventuality);
    if (rateInfo) {
      eventuality.exchangeRateDate = rateInfo.dateStr;
      eventuality.appliedExchangeRate = rateInfo.rate;
      eventuality.consumptionCurrency = 'Bs';
    }

    const detailRepo = em.getRepository(EventualityExtractionDetail);
    const prevItems = await detailRepo.find({
      where: { eventualityId: id },
      relations: { inventoryVariant: { product: true } },
    });
    const { sircaItems, sircaIds, nonSircaItems, sircaTotalCost, sircaCoverage } =
      summarizePreservedSircaItems(prevItems);
    const prevById = new Map(nonSircaItems.map((p) => [p.id, p]));
    const editableDtoItems = dto.items.filter((it) => !it.id || !sircaIds.has(it.id));
    await assertStudyExtractionServicesEligible(em, eventuality, editableDtoItems, prevById);

    const nonSircaIds = nonSircaItems.map((p) => p.id).filter(Boolean);
    if (nonSircaIds.length > 0) {
      await detailRepo.delete({ id: In(nonSircaIds) });
    }
    const { payloads, newTotalCost } = buildUpdatedExtractionPayloads(
      eventuality,
      editableDtoItems,
      prevById,
    );
    const savedEditableItems =
      payloads.length > 0 ? await detailRepo.save(payloads.map((p) => detailRepo.create(p))) : [];

    const combinedTotalCost = Number((newTotalCost + sircaTotalCost).toFixed(2));
    const newCoverage = Number(
      (newTotalCost * Number(eventuality.appliedFactor) + sircaCoverage).toFixed(2),
    );
    const effectiveCoverage = await this.adjustLockedCoverage(em, eventuality, newCoverage);

    eventuality.totalCost = combinedTotalCost;
    eventuality.totalCoverageDeducted = effectiveCoverage;
    eventuality.reservedCoverageAmount = effectiveCoverage;
    if (
      eventuality.type === EventualityType.STUDY &&
      eventuality.status === EventualityStatus.SCHEDULED
    ) {
      eventuality.status = EventualityStatus.UNDER_ADMIN_REVIEW;
    }

    const saved = await em.getRepository(Eventuality).save(eventuality);
    saved.extractionDetails = [...sircaItems, ...savedEditableItems];
    return saved;
  }

  private async loadAndValidateFinalizable(em: EntityManager, id: string): Promise<Eventuality> {
    const eventuality = await em.getRepository(Eventuality).findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!eventuality) throw new EntityNotFoundException('Eventualidad', id);

    if (
      eventuality.status !== EventualityStatus.UNDER_ADMIN_REVIEW &&
      eventuality.status !== EventualityStatus.WAITING_INVOICE
    ) {
      throw new InvalidDomainOperationException(
        `Solo eventualidades en espera de factura o revisión administrativa pueden liquidarse (estado actual: ${eventuality.status}).`,
      );
    }

    if (INVOICE_MANDATORY_TYPES.has(eventuality.type)) {
      const invoices = await em.getRepository(EventualityProviderInvoice).find({
        where: { eventualityId: id },
      });
      if (!invoices || invoices.length === 0) {
        throw new InvalidDomainOperationException(
          'Debe registrar al menos una factura fiscal del proveedor antes de liquidar la eventualidad.',
        );
      }
    }
    return eventuality;
  }

  private assertEditableStatus(eventuality: Eventuality): void {
    const canEdit =
      eventuality.status === EventualityStatus.UNDER_ADMIN_REVIEW ||
      eventuality.status === EventualityStatus.WAITING_INVOICE ||
      eventuality.status === EventualityStatus.CLINIC_PROCESS ||
      (eventuality.type === EventualityType.STUDY &&
        eventuality.status === EventualityStatus.SCHEDULED);
    if (!canEdit) {
      throw new InvalidDomainOperationException(
        `No se pueden editar insumos en estado ${eventuality.status}.`,
      );
    }
  }

  private async adjustLockedCoverage(
    em: EntityManager,
    eventuality: Eventuality,
    newCoverage: number,
  ): Promise<number> {
    const oldLocked = Number(eventuality.reservedCoverageAmount || 0);
    if (eventuality.type === EventualityType.HOSPITALIZATION) {
      const capRes = await this.coveragePeriodService.updateLockedCoverageWithCap(
        eventuality.coveragePeriodId,
        oldLocked,
        newCoverage,
        em,
      );
      return capRes.actualLockedAmount;
    }
    await this.coveragePeriodService.updateLockedCoverageAmount(
      eventuality.coveragePeriodId,
      oldLocked,
      newCoverage,
      em,
    );
    return newCoverage;
  }

  private async resolveCappedCoverage(
    em: EntityManager,
    eventuality: Eventuality,
    requiredCoverage: number,
  ): Promise<number> {
    const period = await em.getRepository(ContractCoveragePeriod).findOne({
      where: { id: eventuality.coveragePeriodId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!period) return requiredCoverage;

    const currentReserved = Number(eventuality.reservedCoverageAmount || 0);
    const otherReserved = Math.max(0, Number(period.reservedCoverage || 0) - currentReserved);
    const threshold = await this.systemSettingsService.getNumeric(
      'EVENTUALITY_ALERT_THRESHOLD',
      80,
    );
    return calculateCoverageCapAndExcess({
      initialCoverage: Number(period.initialCoverage || 0),
      consumedCoverage: Number(period.consumedCoverage || 0),
      otherReservedCoverage: otherReserved,
      requiredCoverageWithFactor: requiredCoverage,
      alertThresholdPercentage: threshold,
    }).effectiveLockedAmount;
  }

  private async resolveExchangeRate(exchangeRateDate: string) {
    const rateRecord =
      await this.exchangeRateService.getLatestExchangeRateOnOrBefore(exchangeRateDate);
    if (!rateRecord || !rateRecord.rateUsd || Number(rateRecord.rateUsd) <= 0) {
      throw new InvalidDomainOperationException(
        `No se encontró una tasa de cambio BCV disponible para la fecha "${exchangeRateDate}".`,
      );
    }
    return {
      rate: Number(rateRecord.rateUsd),
      dateStr: formatToISODateString(rateRecord.date ?? exchangeRateDate),
    };
  }
}
