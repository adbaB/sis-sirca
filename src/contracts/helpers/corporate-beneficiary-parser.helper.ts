import { BadRequestException } from '@nestjs/common';
import { DateTime } from 'luxon';
import { TypeIdentityCard } from '../../persons/entities/person.entity';
import { Plan } from '../../plans/entities/plan.entity';
import { Parentesco, PersonRole } from '../entities/contract-person.entity';
import {
  BulkBeneficiaryParseResponse,
  BulkBeneficiaryRowResult,
  ParsedBulkBeneficiary,
} from '../interfaces/corporate-bulk-import.interface';
import { getContractPersonAgeDetail } from './contract-date-formatter.helper';
import {
  parseTabularDateToIso,
  RawSheetRow,
  readTabularSheetRows,
} from './tabular-sheet-reader.helper';

export const MAX_BULK_BENEFICIARY_ROWS = 500;

const ALLOWED_DOC_TYPES = new Set<string>([
  TypeIdentityCard.V,
  TypeIdentityCard.E,
  TypeIdentityCard.P,
  TypeIdentityCard.C,
  TypeIdentityCard.PN,
]);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const HEADER_MAP: Record<string, string> = {
  'tipo doc': 'typeIdentityCard',
  'tipo documento': 'typeIdentityCard',
  'nro documento': 'identityCard',
  'numero documento': 'identityCard',
  documento: 'identityCard',
  cedula: 'identityCard',
  'nombre completo': 'name',
  nombre: 'name',
  'fecha nacimiento': 'birthDate',
  'fecha de nacimiento': 'birthDate',
  genero: 'gender',
  sexo: 'gender',
  plan: 'plan',
  parentesco: 'relationship',
  'peso (kg)': 'weight',
  peso: 'weight',
  'talla (m)': 'height',
  talla: 'height',
  estatura: 'height',
  telefono: 'phone',
  correo: 'email',
  email: 'email',
  direccion: 'address',
  ciudad: 'city',
  estado: 'state',
  ocupacion: 'occupation',
};

function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function buildColumnMap(headers: readonly string[]): Record<string, number> {
  const map: Record<string, number> = {};
  headers.forEach((rawHeader, index) => {
    const key = HEADER_MAP[normalizeText(rawHeader)];
    if (key && map[key] === undefined) {
      map[key] = index;
    }
  });
  return map;
}

function parseGenderValue(raw: string): boolean | null {
  const normalized = normalizeText(raw);
  if (normalized === 'm' || normalized === 'masculino' || normalized === 'hombre') return true;
  if (normalized === 'f' || normalized === 'femenino' || normalized === 'mujer') return false;
  return null;
}

function parsePositiveDecimal(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

function parseRelationship(raw: string): { value: Parentesco; error?: string } {
  if (!raw.trim()) return { value: Parentesco.OTRO };
  const normalized = normalizeText(raw).toUpperCase();
  const match = Object.values(Parentesco).find((p) => p === normalized);
  return match
    ? { value: match }
    : { value: Parentesco.OTRO, error: `Parentesco inválido: "${raw}".` };
}

function validateRow(
  row: RawSheetRow,
  colMap: Record<string, number>,
  planByName: Map<string, Plan>,
  seenDocs: Map<string, number>,
  referenceDate: DateTime,
): BulkBeneficiaryRowResult {
  const get = (field: string): string => {
    const idx = colMap[field];
    return idx !== undefined ? (row.cells[idx] ?? '').trim() : '';
  };

  const errors: string[] = [];
  const rawDocType = get('typeIdentityCard').toUpperCase();
  const docType = ALLOWED_DOC_TYPES.has(rawDocType) ? (rawDocType as TypeIdentityCard) : null;
  if (!docType) errors.push(`Tipo Doc inválido ("${rawDocType || 'vacío'}"). Use V, E, P, C o PN.`);

  const identityCard = get('identityCard')
    .replace(/^(V|E|P|C|PN)[-_\s]?/i, '')
    .replace(/\./g, '')
    .trim();
  if (!identityCard) {
    errors.push('Nro Documento es obligatorio.');
  } else if (docType) {
    const docKey = `${docType}-${identityCard}`;
    const firstRow = seenDocs.get(docKey);
    if (firstRow !== undefined)
      errors.push(`Documento ${docKey} duplicado en el archivo (fila ${firstRow}).`);
    else seenDocs.set(docKey, row.rowNumber);
  }

  const name = get('name');
  if (!name) errors.push('Nombre Completo es obligatorio.');

  const birthDateIso = parseTabularDateToIso(get('birthDate'), referenceDate);
  if (!birthDateIso)
    errors.push('Fecha Nacimiento inválida o futura (use YYYY-MM-DD o DD/MM/YYYY).');

  const gender = parseGenderValue(get('gender'));
  if (gender === null) errors.push('Genero inválido (use M/Masculino o F/Femenino).');

  const planRaw = get('plan');
  const matchedPlan = planRaw ? planByName.get(normalizeText(planRaw)) : undefined;
  if (!matchedPlan) {
    errors.push(`Plan "${planRaw || 'vacío'}" no coincide con un plan activo.`);
  } else if (birthDateIso) {
    const age = getContractPersonAgeDetail(birthDateIso, referenceDate);
    const totalMonths = age.years * 12 + age.months;
    if (age.years === 0 && matchedPlan.minMonths != null && totalMonths < matchedPlan.minMonths) {
      errors.push(
        `Edad (${totalMonths} meses) menor al mínimo del plan (${matchedPlan.minMonths} meses).`,
      );
    } else if (age.years < matchedPlan.minAge || age.years > matchedPlan.maxAge) {
      errors.push(
        `Edad (${age.years} años) fuera del rango permitido por ${matchedPlan.name} (${matchedPlan.minAge}-${matchedPlan.maxAge} años).`,
      );
    }
  }

  const weight = parsePositiveDecimal(get('weight'));
  if (weight === null) errors.push('Peso (kg) debe ser un número mayor a 0.');

  let height = parsePositiveDecimal(get('height'));
  if (height === null) errors.push('Talla (m) debe ser un número mayor a 0.');
  else if (height > 10) height = Number((height / 100).toFixed(2));

  const relParsed = parseRelationship(get('relationship'));
  if (relParsed.error) errors.push(relParsed.error);

  const email = get('email') || undefined;
  if (email && !EMAIL_REGEX.test(email)) errors.push(`Correo inválido: "${email}".`);

  if (
    errors.length > 0 ||
    !docType ||
    !birthDateIso ||
    gender === null ||
    !matchedPlan ||
    !weight ||
    !height
  ) {
    return { rowNumber: row.rowNumber, status: 'ERROR', errors, warnings: [], beneficiary: null };
  }

  const beneficiary: ParsedBulkBeneficiary = {
    typeIdentityCard: docType,
    identityCard,
    name,
    birthDate: birthDateIso,
    gender,
    planId: matchedPlan.id,
    planName: matchedPlan.name,
    planAmount: Number(matchedPlan.amount),
    role: PersonRole.AFILIADO,
    relationship: relParsed.value,
    weight,
    height,
    ...(get('phone') ? { phone: get('phone') } : {}),
    ...(email ? { email } : {}),
    ...(get('address') ? { address: get('address') } : {}),
    ...(get('city') ? { city: get('city') } : {}),
    ...(get('state') ? { state: get('state') } : {}),
    ...(get('occupation') ? { occupation: get('occupation') } : {}),
  };

  return { rowNumber: row.rowNumber, status: 'VALID', errors: [], warnings: [], beneficiary };
}

/**
 * Parsea y valida sintácticamente un archivo `.xlsx` o `.csv` de nómina corporativa.
 */
export async function parseCorporateBeneficiaryBuffer(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
  activePlans: readonly Plan[],
  referenceDate: DateTime,
): Promise<BulkBeneficiaryParseResponse> {
  const { headers, dataRows } = await readTabularSheetRows(buffer, fileName, mimeType);
  if (dataRows.length > MAX_BULK_BENEFICIARY_ROWS) {
    throw new BadRequestException(
      `El archivo excede el máximo permitido de ${MAX_BULK_BENEFICIARY_ROWS} filas por carga.`,
    );
  }

  const colMap = buildColumnMap(headers);
  const planByName = new Map<string, Plan>();
  for (const plan of activePlans) {
    planByName.set(normalizeText(plan.name), plan);
  }

  const seenDocs = new Map<string, number>();
  const rows = dataRows.map((row) => validateRow(row, colMap, planByName, seenDocs, referenceDate));
  const validBeneficiaries = rows
    .filter((r): r is BulkBeneficiaryRowResult & { beneficiary: ParsedBulkBeneficiary } =>
      Boolean(r.status === 'VALID' && r.beneficiary),
    )
    .map((r) => r.beneficiary);

  return {
    totalRows: rows.length,
    validCount: validBeneficiaries.length,
    errorCount: rows.length - validBeneficiaries.length,
    rows,
    validBeneficiaries,
  };
}
