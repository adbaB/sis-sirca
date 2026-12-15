const SENSITIVE_KEY_FRAGMENTS = [
  'password',
  'token',
  'secret',
  'authorization',
  'cookie',
  'signature',
  'digitalsignature',
  'encrypted',
  'initial_vector',
  'initialvector',
  'buffer',
  'base64',
] as const;

const PHI_KEY_FRAGMENTS = [
  'diagnosis',
  'diagnoses',
  'cie10',
  'medicalreport',
  'findings',
  'physicalexam',
  'anamnesis',
  'reasonforconsultation',
  'personalhistory',
  'familyhistory',
  'indications',
  'treatmentplan',
  'evolution',
  'clinicalnotes',
  'healthdeclaration',
  'preexisting',
  'symptoms',
  'vitalsigns',
  'ocrtext',
  'rawtext',
  'extractedtext',
  'transcript',
] as const;

const CLINICAL_EXTRA_BLOCKED_KEYS = new Set(['observations', 'notes', 'description', 'reason']);
const MAX_STRING_LENGTH = 160;
const MAX_KEYS_PER_LEVEL = 20;
const MAX_DEPTH = 2;

export interface SanitizeAuditOptions {
  readonly isClinicalModule?: boolean;
}

export interface UploadedFileMetadata {
  readonly fileName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9_]/g, '');
}

function isBlockedKey(key: string, isClinicalModule: boolean): boolean {
  const normalized = normalizeKey(key);
  if (SENSITIVE_KEY_FRAGMENTS.some((frag) => normalized.includes(frag))) {
    return true;
  }
  if (PHI_KEY_FRAGMENTS.some((frag) => normalized.includes(frag))) {
    return true;
  }
  if (isClinicalModule && CLINICAL_EXTRA_BLOCKED_KEYS.has(normalized)) {
    return true;
  }
  return false;
}

function truncateString(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= MAX_STRING_LENGTH) {
    return trimmed;
  }
  return `${trimmed.slice(0, MAX_STRING_LENGTH)}…`;
}

function sanitizeArray(arr: readonly unknown[]): unknown {
  if (arr.length === 0) return [];
  if (
    arr.length <= 5 &&
    arr.every((item) => typeof item === 'string' || typeof item === 'number')
  ) {
    return arr.map((item) => (typeof item === 'string' ? truncateString(item) : item));
  }
  return { count: arr.length };
}

function sanitizeValue(value: unknown, depth: number, isClinicalModule: boolean): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'boolean' || typeof value === 'number') {
    return Number.isNaN(value) ? undefined : value;
  }
  if (typeof value === 'string') return truncateString(value);
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return undefined;
  if (Array.isArray(value)) return sanitizeArray(value);
  if (typeof value === 'object') {
    if (depth >= MAX_DEPTH) return undefined;
    return sanitizeObject(value as Record<string, unknown>, depth + 1, isClinicalModule);
  }
  return undefined;
}

function sanitizeObject(
  input: Record<string, unknown>,
  depth: number,
  isClinicalModule: boolean,
): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  let count = 0;

  for (const [key, rawValue] of Object.entries(input)) {
    if (count >= MAX_KEYS_PER_LEVEL) break;
    if (isBlockedKey(key, isClinicalModule)) continue;
    const sanitized = sanitizeValue(rawValue, depth, isClinicalModule);
    if (sanitized !== undefined) {
      output[key] = sanitized;
      count += 1;
    }
  }
  return output;
}

/**
 * Limpia payloads y metadatos de auditoría aplicando política estricta de secretos y Cero-PHI.
 */
export function sanitizeAuditMetadata(
  input: Record<string, unknown> | null | undefined,
  options?: SanitizeAuditOptions,
): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Buffer.isBuffer(input)) {
    return {};
  }
  return sanitizeObject(input, 0, Boolean(options?.isClinicalModule));
}

/**
 * Extrae únicamente metadatos seguros de un archivo subido (sin exponer buffers binarios).
 */
export function summarizeUploadedFile(
  file?: {
    readonly originalname?: string;
    readonly mimetype?: string;
    readonly size?: number;
  } | null,
): UploadedFileMetadata | null {
  if (!file) return null;
  return {
    fileName: truncateString(file.originalname ?? 'archivo'),
    mimeType: file.mimetype ?? 'application/octet-stream',
    sizeBytes: typeof file.size === 'number' && file.size >= 0 ? file.size : 0,
  };
}
