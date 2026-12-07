import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DateTime } from 'luxon';

export interface RawSheetRow {
  readonly rowNumber: number;
  readonly cells: readonly string[];
}

function formatCellValue(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date && !isNaN(value.getTime())) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof value === 'object') {
    if ('result' in value && value.result !== undefined) {
      return formatCellValue(value.result as ExcelJS.CellValue);
    }
    if ('text' in value && typeof value.text === 'string') return value.text.trim();
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText
        .map((part) => part.text ?? '')
        .join('')
        .trim();
    }
    return '';
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value)) return String(value);
    return String(value);
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value).trim();
}

function detectCsvDelimiter(firstLine: string): ',' | ';' {
  let commas = 0;
  let semis = 0;
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === ',') commas++;
    else if (!inQuotes && ch === ';') semis++;
  }
  return semis > commas ? ';' : ',';
}

function parseCsvRows(csvText: string): string[][] {
  const clean = csvText.replace(/^\uFEFF/, '');
  const firstBreak = clean.search(/\r?\n/);
  const firstLine = firstBreak >= 0 ? clean.slice(0, firstBreak) : clean;
  const delimiter = detectCsvDelimiter(firstLine);

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

/**
 * Lee las filas de una hoja `.xlsx` o `.csv` devolviendo la cabecera y las filas de datos con su número de fila (base 1).
 */
export async function readTabularSheetRows(
  buffer: Buffer,
  fileName: string,
  mimeType: string,
): Promise<{ headers: string[]; dataRows: RawSheetRow[] }> {
  const isCsv = fileName.toLowerCase().endsWith('.csv') || mimeType.toLowerCase().includes('csv');

  if (isCsv) {
    const parsed = parseCsvRows(buffer.toString('utf8'));
    if (parsed.length < 2) {
      throw new BadRequestException('El archivo CSV no contiene filas de beneficiarios.');
    }
    return {
      headers: parsed[0],
      dataRows: parsed.slice(1).map((cells, idx) => ({ rowNumber: idx + 2, cells })),
    };
  }

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new BadRequestException(
      'No se pudo leer el archivo Excel (.xlsx). Verifique que no esté corrupto.',
    );
  }

  const worksheet = workbook.worksheets[0];
  if (!worksheet || worksheet.rowCount < 2) {
    throw new BadRequestException('El archivo Excel no contiene hojas o filas de beneficiarios.');
  }

  const headers: string[] = [];
  worksheet.getRow(1).eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber - 1] = formatCellValue(cell.value);
  });

  const dataRows: RawSheetRow[] = [];
  for (let r = 2; r <= worksheet.rowCount; r++) {
    const row = worksheet.getRow(r);
    const cells: string[] = [];
    for (let c = 1; c <= headers.length; c++) {
      cells.push(formatCellValue(row.getCell(c).value));
    }
    if (cells.some((c) => c !== '')) {
      dataRows.push({ rowNumber: r, cells });
    }
  }

  if (dataRows.length === 0) {
    throw new BadRequestException('No se encontraron filas de beneficiarios en el archivo.');
  }

  return { headers, dataRows };
}

/**
 * Normaliza texto de fecha (YYYY-MM-DD, DD/MM/YYYY, serial Excel) a YYYY-MM-DD y valida no futura.
 */
export function parseTabularDateToIso(raw: string, referenceDate: DateTime): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed);
    const utcMs = Math.round((serial - 25569) * 86400 * 1000);
    const dt = DateTime.fromMillis(utcMs, { zone: 'utc' });
    if (dt.isValid && dt.startOf('day') <= referenceDate.startOf('day')) {
      return dt.toFormat('yyyy-MM-dd');
    }
    return null;
  }

  let dt = DateTime.fromISO(trimmed, { zone: 'utc' });
  if (!dt.isValid) {
    for (const fmt of ['dd/MM/yyyy', 'd/M/yyyy', 'dd-MM-yyyy', 'd-M-yyyy']) {
      dt = DateTime.fromFormat(trimmed, fmt, { zone: 'utc' });
      if (dt.isValid) break;
    }
  }

  if (!dt.isValid) return null;
  const iso = dt.toFormat('yyyy-MM-dd');
  return iso <= referenceDate.toFormat('yyyy-MM-dd') ? iso : null;
}
