import { DateTime } from 'luxon';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { MONTH_NAMES_ES } from '../report-utils';

export interface FiscalCompanyHeader {
  readonly companyName: string;
  readonly rif: string;
  readonly address: string;
  readonly legalTitle: string;
}

const DEFAULT_COMPANY_NAME = 'SALUD INTEGRAL EL ROSARIO, C.A.';
const DEFAULT_COMPANY_RIF = 'J - 50177638-5';
const DEFAULT_COMPANY_ADDRESS = 'Carretera K Edificio Hospital el Rosario Piso 1 Local S/N';
const DEFAULT_LEGAL_TITLE =
  'REPORTE DE MOVIMIENTO DE INVENTARIO SEGÚN ARTÍCULO 177 DEL REGLAMENTO DE IMPUESTO SOBRE LA RENTA';

export function resolveFiscalCompanyHeader(): FiscalCompanyHeader {
  const name = process.env.COMPANY_FISCAL_NAME?.trim() || DEFAULT_COMPANY_NAME;
  const rif = process.env.COMPANY_FISCAL_RIF?.trim() || DEFAULT_COMPANY_RIF;
  const address = process.env.COMPANY_FISCAL_ADDRESS?.trim() || DEFAULT_COMPANY_ADDRESS;
  return {
    companyName: name,
    rif,
    address,
    legalTitle: DEFAULT_LEGAL_TITLE,
  };
}

export function formatArt177PeriodLabels(
  startDateIso: string,
  endDateIso: string,
): {
  readonly headerPeriodLabel: string;
  readonly sheetName: string;
} {
  const startDt = DateTime.fromISO(startDateIso, { zone: CARACAS_ZONE }).startOf('day');
  const endDt = DateTime.fromISO(endDateIso, { zone: CARACAS_ZONE }).startOf('day');

  if (
    startDt.isValid &&
    endDt.isValid &&
    startDt.day === 1 &&
    startDt.hasSame(endDt, 'month') &&
    endDt.day === endDt.daysInMonth
  ) {
    const monthName = (MONTH_NAMES_ES[startDt.month - 1] ?? '').toUpperCase();
    const label = `${monthName} ${startDt.year}`;
    return {
      headerPeriodLabel: `Mes: ${label}`,
      sheetName: label,
    };
  }

  const startFmt = startDateIso.split('-').reverse().join('/');
  const endFmt = endDateIso.split('-').reverse().join('/');
  return {
    headerPeriodLabel: `Período: ${startFmt} al ${endFmt}`,
    sheetName: 'Art. 177 ISLR',
  };
}
