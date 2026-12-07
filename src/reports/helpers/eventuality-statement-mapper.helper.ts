import { BadRequestException } from '@nestjs/common';
import { DateTime } from 'luxon';
import { CARACAS_ZONE, formatDateES } from '../../common/utils/date.util';
import { ContractCoveragePeriod } from '../../contracts/entities/contract-coverage-period.entity';
import { EventualityMovement } from '../../eventualities/entities/eventuality-movement.entity';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import { EventualityStatementQueryDto } from '../dto/eventuality-statement-query.dto';
import {
  DetailedEventualityInput,
  DetailedMovementInput,
  DetailedStatementResult,
  EVENTUALITY_TYPE_LABELS,
  EVENTUALITY_TYPE_ORDER,
  GeneralStatementResult,
  StatementPeriodInput,
} from './eventuality-statement.helper';

export interface ValidatedStatementScope {
  readonly startOfDay?: Date;
  readonly endOfDay?: Date;
  readonly startDate?: string;
  readonly endDate?: string;
  readonly filtersSummary: string;
}

const fmtUsd = (n: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function validateStatementScope(
  query: EventualityStatementQueryDto,
): ValidatedStatementScope {
  const hasStart = Boolean(query.startDate);
  const hasEnd = Boolean(query.endDate);
  if (hasStart !== hasEnd) {
    throw new BadRequestException('Debe indicar tanto startDate como endDate.');
  }

  const hasSubject = Boolean(query.contractId || query.contractPersonId || query.personId);
  if (!hasSubject && (!hasStart || !hasEnd)) {
    throw new BadRequestException(
      'Debe indicar un contrato, afiliado o persona, o bien un rango completo de fechas (startDate y endDate).',
    );
  }

  let startOfDay: Date | undefined;
  let endOfDay: Date | undefined;
  if (query.startDate && query.endDate) {
    const startDt = DateTime.fromISO(query.startDate, { zone: CARACAS_ZONE });
    const endDt = DateTime.fromISO(query.endDate, { zone: CARACAS_ZONE });
    if (!startDt.isValid || !endDt.isValid) {
      throw new BadRequestException(
        'Las fechas proporcionadas no tienen un formato válido (YYYY-MM-DD).',
      );
    }
    if (startDt.startOf('day') > endDt.endOf('day')) {
      throw new BadRequestException('La fecha inicial no puede ser posterior a la fecha final.');
    }
    startOfDay = startDt.startOf('day').toJSDate();
    endOfDay = endDt.endOf('day').toJSDate();
  }

  const parts: string[] = [];
  if (query.contractId) parts.push('Contrato filtrado');
  if (query.contractPersonId) parts.push('Afiliación filtrada');
  if (query.personId) parts.push('Persona filtrada');
  if (query.portfolioId) parts.push('Cartera filtrada');
  if (query.eventualityType) parts.push(`Tipo: ${EVENTUALITY_TYPE_LABELS[query.eventualityType]}`);
  parts.push(
    query.startDate && query.endDate
      ? `Período: ${formatDateES(query.startDate, 'dd/MM/yyyy')} al ${formatDateES(query.endDate, 'dd/MM/yyyy')}`
      : 'Historial completo de períodos',
  );

  return {
    startOfDay,
    endOfDay,
    startDate: query.startDate,
    endDate: query.endDate,
    filtersSummary: parts.join(' · '),
  };
}

export function mapPeriodEntityToInput(ccp: ContractCoveragePeriod): StatementPeriodInput {
  return {
    id: ccp.id,
    contractId: ccp.contractId,
    contractCode: ccp.contract?.code ?? 'N/A',
    portfolioName: ccp.contract?.portfolio?.name ?? 'Sin Cartera',
    contractPersonId: ccp.contractPersonId,
    personId: ccp.contractPerson?.person?.id ?? '',
    identityCard: ccp.contractPerson?.person
      ? `${ccp.contractPerson.person.typeIdentityCard}-${ccp.contractPerson.person.identityCard}`
      : 'N/A',
    personName: ccp.contractPerson?.person?.name ?? 'N/A',
    role: ccp.contractPerson?.role ?? ('AFILIADO' as StatementPeriodInput['role']),
    planName: ccp.contractPerson?.plan?.name ?? 'Sin Plan',
    periodNumber: ccp.periodNumber,
    startDate: ccp.startDate,
    expirationDate: ccp.expirationDate,
    status: ccp.status,
    initialCoverage: Number(ccp.initialCoverage || 0),
    reservedCoverage: Number(ccp.reservedCoverage || 0),
    consumedCoverage: Number(ccp.consumedCoverage || 0),
    remainingCoverage: Number(ccp.remainingCoverage || 0),
  };
}

export function mapEventualityEntityToInput(e: Eventuality): DetailedEventualityInput {
  return {
    id: e.id,
    coveragePeriodId: e.coveragePeriodId,
    claimNumber: e.claimNumber,
    type: e.type,
    status: e.status,
    clinicName: e.clinicName,
    doctorName: e.doctor ? `${e.doctor.firstName} ${e.doctor.lastName}` : null,
    totalCost: Number(e.totalCost || 0),
    totalCoverageDeducted: Number(e.totalCoverageDeducted || 0),
    reservedCoverageAmount: Number(e.reservedCoverageAmount || 0),
    createdAt: e.createdAt,
  };
}

export function mapMovementEntityToInput(m: EventualityMovement): DetailedMovementInput {
  return {
    id: m.id,
    eventualityId: m.eventualityId,
    coveragePeriodId: m.coveragePeriodId,
    category: m.category,
    description: m.description,
    costAmount: Number(m.costAmount || 0),
    coverageDeductedAmount: Number(m.coverageDeductedAmount || 0),
    consumesLimit: m.consumesLimit,
    createdAt: m.createdAt,
  };
}

export function buildGeneralPdfPayload(statement: GeneralStatementResult) {
  const rows = statement.rows.map((r) => ({
    ...r,
    initialCoverageFmt: fmtUsd(r.initialCoverage),
    reservedCoverageFmt: fmtUsd(r.reservedCoverage),
    consumedCoverageFmt: fmtUsd(r.consumedCoverage),
    remainingCoverageFmt: fmtUsd(r.remainingCoverage),
    usagePercentageFmt: r.usagePercentage.toFixed(1),
    patientExcessFmt: fmtUsd(r.patientExcessTotal),
    typeBadges: EVENTUALITY_TYPE_ORDER.filter((t) => r.byType[t].count > 0).map(
      (t) =>
        `${EVENTUALITY_TYPE_LABELS[t]}: ${r.byType[t].count} ($${fmtUsd(r.byType[t].coveredAmount)})`,
    ),
  }));
  const typeSummary = statement.typeSummary.map((item) => ({
    ...item,
    totalCostFmt: fmtUsd(item.totalCost),
    totalCoveredFmt: fmtUsd(item.totalCovered),
    totalPatientExcessFmt: fmtUsd(item.totalPatientExcess),
    percentageFmt: item.percentageOfConsumed.toFixed(1),
  }));
  const t = statement.totals;
  return {
    rows,
    typeSummary,
    hasRows: rows.length > 0,
    kpis: {
      periodCount: t.periodCount,
      initialCoverageFmt: fmtUsd(t.initialCoverageTotal),
      reservedCoverageFmt: fmtUsd(t.reservedCoverageTotal),
      consumedCoverageFmt: fmtUsd(t.consumedCoverageTotal),
      remainingCoverageFmt: fmtUsd(t.remainingCoverageTotal),
      patientExcessFmt: fmtUsd(t.patientExcessTotal),
      eventualityCountTotal: t.eventualityCountTotal,
    },
  };
}

export function buildDetailedPdfPayload(statement: DetailedStatementResult) {
  const blocks = statement.blocks.map((b) => ({
    ...b,
    initialCoverageFmt: fmtUsd(b.initialCoverage),
    openingBalanceFmt: fmtUsd(b.openingBalance),
    reservedCoverageFmt: fmtUsd(b.reservedCoverage),
    consumedCoverageFmt: fmtUsd(b.consumedCoverage),
    remainingCoverageFmt: fmtUsd(b.remainingCoverage),
    totalDeductedFmt: fmtUsd(b.totalDeductedInMovements),
    hasEventualities: b.eventualities.length > 0,
    eventualities: b.eventualities.map((e) => ({
      ...e,
      totalCostFmt: fmtUsd(e.totalCost),
      totalCoveredFmt: fmtUsd(e.totalCoverageDeducted),
      reservedFmt: fmtUsd(e.reservedCoverageAmount),
      patientExcessFmt: fmtUsd(e.patientExcessAmount),
      closingBalanceFmt: fmtUsd(e.closingRemainingBalance),
      hasMovements: e.movements.length > 0,
      movements: e.movements.map((m) => ({
        ...m,
        costAmountFmt: fmtUsd(m.costAmount),
        deductedFmt: fmtUsd(m.coverageDeductedAmount),
        runningBalanceFmt: fmtUsd(m.runningRemainingBalance),
        consumesLimitLabel: m.consumesLimit ? 'Sí' : 'No',
      })),
    })),
  }));
  const gt = statement.grandTotals;
  return {
    blocks,
    hasBlocks: blocks.length > 0,
    grandTotals: {
      ...gt,
      totalCostFmt: fmtUsd(gt.totalCost),
      totalCoveredFmt: fmtUsd(gt.totalCovered),
      totalReservedFmt: fmtUsd(gt.totalReserved),
      totalPatientExcessFmt: fmtUsd(gt.totalPatientExcess),
    },
  };
}
