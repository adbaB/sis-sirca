const MAX_IP_LENGTH = 64;
const MAX_USER_AGENT_LENGTH = 300;
const MAX_HTTP_PATH_LENGTH = 250;

export type RawHeaders = Record<string, string | string[] | undefined>;

function readHeaderValue(headers: RawHeaders, name: string): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  if (Array.isArray(value)) {
    return value[0];
  }
  return typeof value === 'string' ? value : undefined;
}

/**
 * Extrae y normaliza la dirección IP real del cliente respetando proxies (`x-forwarded-for`).
 */
export function extractClientIp(headers: RawHeaders, fallbackIp?: string | null): string | null {
  const forwarded = readHeaderValue(headers, 'x-forwarded-for');
  const realIp = readHeaderValue(headers, 'x-real-ip');
  const firstForwarded = forwarded?.split(',')[0]?.trim();
  const raw = firstForwarded || realIp?.trim() || fallbackIp?.trim();

  if (!raw) return null;
  const normalized = raw.startsWith('::ffff:') ? raw.slice(7) : raw;
  return normalized.slice(0, MAX_IP_LENGTH);
}

/**
 * Extrae el User-Agent del cliente truncado a un máximo seguro.
 */
export function extractUserAgent(headers: RawHeaders): string | null {
  const ua = readHeaderValue(headers, 'user-agent')?.trim();
  if (!ua) return null;
  return ua.slice(0, MAX_USER_AGENT_LENGTH);
}

/**
 * Extrae la ruta HTTP sin query strings ni tokens en URL.
 */
export function sanitizeHttpPath(originalUrl?: string | null): string | null {
  if (!originalUrl) return null;
  const pathname = originalUrl.split('?')[0]?.trim();
  if (!pathname) return null;
  return pathname.slice(0, MAX_HTTP_PATH_LENGTH);
}
