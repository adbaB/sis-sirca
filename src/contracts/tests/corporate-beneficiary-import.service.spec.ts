import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import ExcelJS from 'exceljs';
import { Person, TypeIdentityCard } from '../../persons/entities/person.entity';
import { Plan, PlanStatus } from '../../plans/entities/plan.entity';
import { ContractPerson, PersonRole } from '../entities/contract-person.entity';
import { ContractStatus } from '../entities/contract.entity';
import { CorporateBeneficiaryImportService } from '../services/corporate-beneficiary-import.service';

describe('CorporateBeneficiaryImportService', () => {
  let service: CorporateBeneficiaryImportService;
  let planRepo: { find: jest.Mock };
  let personRepo: { find: jest.Mock };
  let cpRepo: { find: jest.Mock };

  const activePlans: Plan[] = [
    {
      id: 'plan-1',
      name: 'Plan Básico',
      minAge: 1,
      maxAge: 65,
      minMonths: 2,
      amount: 25,
      coverage: 1000,
      status: PlanStatus.ACTIVE,
    } as Plan,
  ];

  beforeEach(async () => {
    planRepo = { find: jest.fn().mockResolvedValue(activePlans) };
    personRepo = { find: jest.fn().mockResolvedValue([]) };
    cpRepo = { find: jest.fn().mockResolvedValue([]) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CorporateBeneficiaryImportService,
        { provide: getRepositoryToken(Plan), useValue: planRepo },
        { provide: getRepositoryToken(Person), useValue: personRepo },
        { provide: getRepositoryToken(ContractPerson), useValue: cpRepo },
      ],
    }).compile();

    service = module.get<CorporateBeneficiaryImportService>(CorporateBeneficiaryImportService);
  });

  it('generates a valid ExcelJS template buffer with 3 sheets', async () => {
    const buffer = await service.generateBulkTemplateBuffer();
    expect(Buffer.isBuffer(buffer)).toBe(true);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);

    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Beneficiarios',
      'Planes Disponibles',
      'Instrucciones',
    ]);
    expect(wb.getWorksheet('Planes Disponibles')?.rowCount).toBe(2);
  });

  it('marks row as ERROR when beneficiary is already AFILIADO in an ACTIVE or SUSPENDED contract', async () => {
    const csv = [
      'Tipo Doc,Nro Documento,Nombre Completo,Fecha Nacimiento,Genero,Plan,Parentesco,Peso (kg),Talla (m)',
      'V,12345678,Pedro Activo,1990-05-10,M,Plan Básico,OTRO,72,1.74',
      'V,87654321,Lucia Existente,1992-07-20,F,Plan Básico,OTRO,60,1.64',
    ].join('\n');

    personRepo.find.mockResolvedValue([
      { id: 'p-1', typeIdentityCard: TypeIdentityCard.V, identityCard: '12345678' },
      { id: 'p-2', typeIdentityCard: TypeIdentityCard.V, identityCard: '87654321' },
    ]);
    cpRepo.find.mockResolvedValue([
      {
        id: 'cp-1',
        role: PersonRole.AFILIADO,
        person: { id: 'p-1', typeIdentityCard: TypeIdentityCard.V, identityCard: '12345678' },
        contract: { id: 'c-1', code: 'SIR-001-00010', status: ContractStatus.ACTIVE },
      },
    ]);

    const file = {
      buffer: Buffer.from(csv, 'utf8'),
      originalname: 'nomina.csv',
      mimetype: 'text/csv',
    } as Express.Multer.File;

    const result = await service.parseAndValidateBulkFile(file);

    expect(result.totalRows).toBe(2);
    expect(result.validCount).toBe(1);
    expect(result.errorCount).toBe(1);

    expect(result.rows[0].status).toBe('ERROR');
    expect(result.rows[0].beneficiary).toBeNull();
    expect(result.rows[0].errors[0]).toContain('SIR-001-00010');

    expect(result.rows[1].status).toBe('VALID');
    expect(result.rows[1].warnings).toHaveLength(1);
    expect(result.validBeneficiaries).toHaveLength(1);
    expect(result.validBeneficiaries[0].identityCard).toBe('87654321');
  });
});
