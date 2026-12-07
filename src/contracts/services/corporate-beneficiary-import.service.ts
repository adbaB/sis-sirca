import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { getCaracasNow } from '../../common/utils/date.util';
import { Person } from '../../persons/entities/person.entity';
import { Plan, PlanStatus } from '../../plans/entities/plan.entity';
import { ContractPerson, PersonRole } from '../entities/contract-person.entity';
import { ContractStatus } from '../entities/contract.entity';
import { parseCorporateBeneficiaryBuffer } from '../helpers/corporate-beneficiary-parser.helper';
import { buildCorporateBulkTemplateBuffer } from '../helpers/corporate-template-builder.helper';
import {
  BulkBeneficiaryParseResponse,
  BulkBeneficiaryRowResult,
  ParsedBulkBeneficiary,
} from '../interfaces/corporate-bulk-import.interface';

@Injectable()
export class CorporateBeneficiaryImportService {
  private readonly logger = new Logger(CorporateBeneficiaryImportService.name);

  constructor(
    @InjectRepository(Plan) private readonly planRepository: Repository<Plan>,
    @InjectRepository(Person) private readonly personRepository: Repository<Person>,
    @InjectRepository(ContractPerson)
    private readonly contractPersonRepository: Repository<ContractPerson>,
  ) {}

  /**
   * Genera una plantilla Excel (.xlsx) con los encabezados corporativos, planes activos e instrucciones.
   */
  async generateBulkTemplateBuffer(): Promise<Buffer> {
    const activePlans = await this.planRepository.find({
      where: { status: PlanStatus.ACTIVE },
      order: { amount: 'ASC' },
    });
    return buildCorporateBulkTemplateBuffer(activePlans);
  }

  /**
   * Parsea y valida en lote un archivo .xlsx o .csv contra planes activos y afiliaciones existentes.
   */
  async parseAndValidateBulkFile(file: Express.Multer.File): Promise<BulkBeneficiaryParseResponse> {
    const activePlans = await this.planRepository.find({ where: { status: PlanStatus.ACTIVE } });
    const parsed = await parseCorporateBeneficiaryBuffer(
      file.buffer,
      file.originalname,
      file.mimetype,
      activePlans,
      getCaracasNow(),
    );

    const identityCards = Array.from(new Set(parsed.validBeneficiaries.map((b) => b.identityCard)));
    if (identityCards.length === 0) {
      this.logger.log(`Bulk parse: total=${parsed.totalRows}, valid=0, error=${parsed.errorCount}`);
      return parsed;
    }

    const existingPersons = await this.personRepository.find({
      where: { identityCard: In(identityCards) },
    });
    const personByDoc = new Map(
      existingPersons.map((p) => [`${p.typeIdentityCard}-${p.identityCard}`, p]),
    );
    const activeCodesByDoc = await this.findActiveAffiliationCodes(existingPersons);

    const rows: BulkBeneficiaryRowResult[] = parsed.rows.map((row) => {
      if (row.status !== 'VALID' || !row.beneficiary) return row;
      const docKey = `${row.beneficiary.typeIdentityCard}-${row.beneficiary.identityCard}`;
      const activeCodes = activeCodesByDoc.get(docKey);
      if (activeCodes && activeCodes.length > 0) {
        return {
          rowNumber: row.rowNumber,
          status: 'ERROR',
          errors: [
            ...row.errors,
            `Ya es beneficiario activo en el contrato ${activeCodes.join(', ')}. Debe ser desafiliado primero.`,
          ],
          warnings: row.warnings,
          beneficiary: null,
        };
      }
      if (personByDoc.has(docKey)) {
        return {
          ...row,
          warnings: [
            ...row.warnings,
            'La persona ya existe en el sistema; se reutilizará y actualizará su ficha al crear el contrato.',
          ],
        };
      }
      return row;
    });

    const validBeneficiaries = rows
      .filter((r): r is BulkBeneficiaryRowResult & { beneficiary: ParsedBulkBeneficiary } =>
        Boolean(r.status === 'VALID' && r.beneficiary),
      )
      .map((r) => r.beneficiary);

    this.logger.log(
      `Bulk parse: total=${rows.length}, valid=${validBeneficiaries.length}, error=${rows.length - validBeneficiaries.length}`,
    );

    return {
      totalRows: rows.length,
      validCount: validBeneficiaries.length,
      errorCount: rows.length - validBeneficiaries.length,
      rows,
      validBeneficiaries,
    };
  }

  private async findActiveAffiliationCodes(
    existingPersons: readonly Person[],
  ): Promise<Map<string, string[]>> {
    const activeCodesByDoc = new Map<string, string[]>();
    if (existingPersons.length === 0) return activeCodesByDoc;

    const activeAffiliations = await this.contractPersonRepository.find({
      where: {
        person: { id: In(existingPersons.map((p) => p.id)) },
        role: PersonRole.AFILIADO,
        contract: { status: In([ContractStatus.ACTIVE, ContractStatus.SUSPENDED]) },
      },
      relations: { person: true, contract: true },
    });
    for (const cp of activeAffiliations) {
      if (!cp.person || !cp.contract) continue;
      const key = `${cp.person.typeIdentityCard}-${cp.person.identityCard}`;
      const list = activeCodesByDoc.get(key) ?? [];
      if (!list.includes(cp.contract.code)) list.push(cp.contract.code);
      activeCodesByDoc.set(key, list);
    }
    return activeCodesByDoc;
  }
}
