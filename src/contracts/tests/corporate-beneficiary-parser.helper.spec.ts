import ExcelJS from 'exceljs';
import { DateTime } from 'luxon';
import { CARACAS_ZONE } from '../../common/utils/date.util';
import { TypeIdentityCard } from '../../persons/entities/person.entity';
import { Plan, PlanStatus } from '../../plans/entities/plan.entity';
import { Parentesco, PersonRole } from '../entities/contract-person.entity';
import { parseCorporateBeneficiaryBuffer } from '../helpers/corporate-beneficiary-parser.helper';

describe('corporate-beneficiary-parser.helper', () => {
  const referenceDate = DateTime.fromISO('2026-10-01T12:00:00', { zone: CARACAS_ZONE });

  const activePlans: Plan[] = [
    {
      id: 'plan-basico',
      name: 'Plan Básico',
      minAge: 1,
      maxAge: 65,
      minMonths: 2,
      amount: 25,
      coverage: 1000,
      status: PlanStatus.ACTIVE,
    } as Plan,
    {
      id: 'plan-infantil',
      name: 'Plan Infantil',
      minAge: 0,
      maxAge: 17,
      minMonths: 3,
      amount: 18,
      coverage: 800,
      status: PlanStatus.ACTIVE,
    } as Plan,
  ];

  it('parses an ExcelJS .xlsx buffer normalizing doc prefix, DD/MM/YYYY date, comma decimals, and height in cm', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Beneficiarios');
    ws.addRow([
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
    ]);
    ws.addRow([
      'V',
      'V-18.123.456',
      'Ana Pérez',
      '15/05/1990',
      'Femenino',
      'plan basico',
      '',
      '62,5',
      '165',
      '04141234567',
      'ana@empresa.com',
      'Av. Principal',
      'Caracas',
      'Distrito Capital',
      'Analista',
    ]);

    const rawBuffer = Buffer.from(await wb.xlsx.writeBuffer());
    const result = await parseCorporateBeneficiaryBuffer(
      rawBuffer,
      'nomina.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      activePlans,
      referenceDate,
    );

    expect(result.totalRows).toBe(1);
    expect(result.validCount).toBe(1);
    expect(result.errorCount).toBe(0);
    expect(result.validBeneficiaries[0]).toEqual({
      typeIdentityCard: TypeIdentityCard.V,
      identityCard: '18123456',
      name: 'Ana Pérez',
      birthDate: '1990-05-15',
      gender: false,
      planId: 'plan-basico',
      planName: 'Plan Básico',
      planAmount: 25,
      role: PersonRole.AFILIADO,
      relationship: Parentesco.OTRO,
      weight: 62.5,
      height: 1.65,
      phone: '04141234567',
      email: 'ana@empresa.com',
      address: 'Av. Principal',
      city: 'Caracas',
      state: 'Distrito Capital',
      occupation: 'Analista',
    });
  });

  it('parses UTF-8 BOM CSV with semicolon delimiter and quoted commas', async () => {
    const csv =
      '\uFEFFTipo Doc;Nro Documento;Nombre Completo;Fecha Nacimiento;Genero;Plan;Parentesco;Peso (kg);Talla (m);Direccion\r\n' +
      'E;82345678;"Luis, Gómez";1988-03-20;M;Plan Básico;OTRO;78.2;1.78;"Calle 1, Edif A"\r\n';

    const result = await parseCorporateBeneficiaryBuffer(
      Buffer.from(csv, 'utf8'),
      'nomina.csv',
      'text/csv',
      activePlans,
      referenceDate,
    );

    expect(result.validCount).toBe(1);
    expect(result.validBeneficiaries[0]).toMatchObject({
      typeIdentityCard: TypeIdentityCard.E,
      identityCard: '82345678',
      name: 'Luis, Gómez',
      birthDate: '1988-03-20',
      gender: true,
      address: 'Calle 1, Edif A',
    });
  });

  it('reports per-row errors for missing fields, unknown plan, out-of-range age, and duplicate document in file', async () => {
    const csv = [
      'Tipo Doc,Nro Documento,Nombre Completo,Fecha Nacimiento,Genero,Plan,Parentesco,Peso (kg),Talla (m)',
      'V,12345678,Carlos Uno,1990-01-10,M,Plan Básico,OTRO,75,1.75',
      'V,12345678,Carlos Duplicado,1992-02-10,M,Plan Básico,OTRO,70,1.72',
      'V,22334455,Abuelo Mayor,1940-01-01,M,Plan Básico,OTRO,70,1.68',
      'V,33445566,Sin Plan,,M,Plan Fantasma,OTRO,0,-1',
    ].join('\n');

    const result = await parseCorporateBeneficiaryBuffer(
      Buffer.from(csv, 'utf8'),
      'errores.csv',
      'text/csv',
      activePlans,
      referenceDate,
    );

    expect(result.totalRows).toBe(4);
    expect(result.validCount).toBe(1);
    expect(result.errorCount).toBe(3);

    expect(result.rows[0].status).toBe('VALID');
    expect(result.rows[1].status).toBe('ERROR');
    expect(result.rows[1].errors.some((e) => /duplicado/i.test(e))).toBe(true);

    expect(result.rows[2].status).toBe('ERROR');
    expect(result.rows[2].errors.some((e) => /edad/i.test(e))).toBe(true);

    expect(result.rows[3].status).toBe('ERROR');
    expect(result.rows[3].errors.length).toBeGreaterThanOrEqual(3);
  });

  it('rejects files exceeding 500 data rows', async () => {
    const header =
      'Tipo Doc,Nro Documento,Nombre Completo,Fecha Nacimiento,Genero,Plan,Parentesco,Peso (kg),Talla (m)';
    const rows = Array.from(
      { length: 501 },
      (_, i) => `V,${10000000 + i},Persona ${i},1990-01-01,M,Plan Básico,OTRO,70,1.7`,
    );
    const csv = [header, ...rows].join('\n');

    await expect(
      parseCorporateBeneficiaryBuffer(
        Buffer.from(csv, 'utf8'),
        'masivo.csv',
        'text/csv',
        activePlans,
        referenceDate,
      ),
    ).rejects.toThrow(/500/);
  });
});
