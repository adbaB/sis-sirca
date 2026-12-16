import type { AuditEndpointDefinition, AuditStatus } from '../interfaces/audit-log.interface';

export interface EntityIdentifierResult {
  readonly entityId: string | null;
  readonly entityCode: string | null;
}

export interface BuildSummaryInput {
  readonly definition: AuditEndpointDefinition;
  readonly status: AuditStatus;
  readonly entityCode: string | null;
  readonly responseBody?: unknown;
  readonly requestBody?: unknown;
  readonly errorMessage?: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Buffer.isBuffer(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function pickString(
  record: Record<string, unknown> | null,
  keys: readonly string[],
): string | null {
  if (!record) return null;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function pickEntityCodeFromRecord(rec: Record<string, unknown> | null): string | null {
  if (!rec) return null;
  const direct = pickString(rec, [
    'code',
    'claimNumber',
    'documentCode',
    'billingMonth',
    'email',
    'name',
  ]);
  if (direct) return direct;

  const reference = pickString(rec, ['referenceNumber', 'reference']);
  if (reference) return `Ref. ${reference}`;

  const paymentRec = asRecord(rec['payment']);
  if (paymentRec) {
    const payRef = pickString(paymentRec, ['referenceNumber', 'reference']);
    if (payRef) return `Ref. ${payRef}`;
  }

  const contractRec = asRecord(rec['contract']);
  if (contractRec) {
    const contractCode = pickString(contractRec, ['code']);
    if (contractCode) return contractCode;
  }

  return null;
}

/**
 * Extrae de manera determinista el ID y el código legible de la entidad afectada.
 */
export function extractEntityIdentifiers(
  params: Record<string, unknown>,
  requestBody: unknown,
  responseBody: unknown,
  definition: AuditEndpointDefinition,
): EntityIdentifierResult {
  const reqRec = asRecord(requestBody);
  const resRec = asRecord(responseBody);
  const resPayment = resRec ? asRecord(resRec['payment']) : null;
  const resUser = resRec ? asRecord(resRec['user']) : null;

  const paramId =
    (definition.entityIdParam ? pickString(params, [definition.entityIdParam]) : null) ??
    pickString(params, [
      'id',
      'contractId',
      'invoiceId',
      'requestId',
      'productId',
      'variantId',
      'key',
    ]);

  const entityId =
    paramId ??
    pickString(resRec, ['id']) ??
    pickString(resPayment, ['id']) ??
    pickString(resUser, ['id']);

  const paramCode = pickString(params, ['key']);
  const entityCode =
    paramCode ??
    pickEntityCodeFromRecord(resRec) ??
    pickEntityCodeFromRecord(reqRec) ??
    (resUser ? pickString(resUser, ['email']) : null);

  return {
    entityId: entityId ? entityId.slice(0, 120) : null,
    entityCode: entityCode ? entityCode.slice(0, 120) : null,
  };
}

function extractAmountLabel(requestBody: unknown, responseBody: unknown): string | null {
  const resRec = asRecord(responseBody);
  const reqRec = asRecord(requestBody);
  const resPayment = resRec ? asRecord(resRec['payment']) : null;
  const raw = resRec?.['amount'] ?? resPayment?.['amount'] ?? reqRec?.['amount'];
  const num = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isFinite(num) || num <= 0) return null;
  return `$${num.toFixed(2)}`;
}

/**
 * Construye un resumen legible en español libre de PHI clínico y secretos.
 */
export function buildSemanticSummary(input: BuildSummaryInput): string {
  const { definition, status, entityCode, requestBody, responseBody, errorMessage } = input;
  const parts: string[] = [definition.label];

  if (entityCode) {
    parts.push(`(${entityCode})`);
  }

  if (!definition.isClinical) {
    const amountLabel = extractAmountLabel(requestBody, responseBody);
    if (amountLabel) {
      parts.push(`por ${amountLabel}`);
    }
  }

  if (status === 'FAILURE') {
    const safeError = errorMessage?.trim() ? `: ${errorMessage.trim().slice(0, 140)}` : '';
    return `Falló — ${parts.join(' ')}${safeError}`;
  }

  return parts.join(' ');
}
