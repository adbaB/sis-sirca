import ExcelJS from 'exceljs';
import { Plan } from '../../plans/entities/plan.entity';
import { Parentesco } from '../entities/contract-person.entity';

const TEMPLATE_HEADERS = [
  'Tipo Doc',
  'Nro Documento',
  'Nombre Completo',
  'Fecha Nacimiento',
  'Genero',
  'Plan',
  'Parentesco',
  'Peso (kg)',
  'Talla (m)',
  'Telefono',
  'Correo',
  'Direccion',
  'Ciudad',
  'Estado',
  'Ocupacion',
];

/**
 * Construye el libro Excel (.xlsx) de plantilla corporativa con hojas Beneficiarios, Planes e Instrucciones.
 */
export async function buildCorporateBulkTemplateBuffer(
  activePlans: readonly Plan[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Beneficiarios');
  const headerRow = sheet.addRow(TEMPLATE_HEADERS);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
  sheet.addRow([
    'V',
    '18123456',
    'EJEMPLO REEMPLAZAR - María Pérez',
    '1990-05-15',
    'F',
    activePlans[0]?.name ?? 'Plan Básico',
    Parentesco.OTRO,
    62.5,
    1.65,
    '04141234567',
    'maria@ejemplo.com',
    'Av. Principal',
    'Caracas',
    'Distrito Capital',
    'Analista',
  ]);
  sheet.columns.forEach((col) => {
    col.width = 20;
  });

  const plansSheet = workbook.addWorksheet('Planes Disponibles');
  const plansHeader = plansSheet.addRow([
    'Nombre',
    'Edad Mínima',
    'Edad Máxima',
    'Meses Mínimos',
    'Tarifa Mensual ($)',
    'Cobertura ($)',
  ]);
  plansHeader.font = { bold: true };
  for (const p of activePlans) {
    plansSheet.addRow([
      p.name,
      p.minAge,
      p.maxAge,
      p.minMonths,
      Number(p.amount),
      Number(p.coverage),
    ]);
  }
  plansSheet.columns.forEach((col) => {
    col.width = 22;
  });

  const guideSheet = workbook.addWorksheet('Instrucciones');
  [
    ['Campo', 'Regla / Formato'],
    ['Tipo Doc', 'Valores permitidos: V, E, P, C, PN'],
    ['Nro Documento', 'Solo número/código (ej: 18123456 o 18123456-1 para PN)'],
    ['Fecha Nacimiento', 'Formato YYYY-MM-DD o DD/MM/YYYY'],
    ['Genero', 'M (Masculino) o F (Femenino)'],
    ['Plan', 'Nombre exacto según la pestaña "Planes Disponibles"'],
    ['Parentesco', `Opcional (default OTRO). Valores: ${Object.values(Parentesco).join(', ')}`],
    ['Peso / Talla', 'Números positivos. Si Talla > 10 se convierte de cm a metros.'],
    [
      'Importante',
      'Reemplace o elimine la fila de ejemplo antes de subir el archivo. Máximo 500 filas.',
    ],
  ].forEach((r) => guideSheet.addRow(r));
  guideSheet.columns.forEach((col) => {
    col.width = 45;
  });

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
