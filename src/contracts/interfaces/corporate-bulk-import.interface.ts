import { TypeIdentityCard } from '../../persons/entities/person.entity';
import { Parentesco, PersonRole } from '../entities/contract-person.entity';

export interface ParsedBulkBeneficiary {
  readonly typeIdentityCard: TypeIdentityCard;
  readonly identityCard: string;
  readonly name: string;
  readonly birthDate: string;
  readonly gender: boolean;
  readonly planId: string;
  readonly planName: string;
  readonly planAmount: number;
  readonly role: PersonRole.AFILIADO;
  readonly relationship: Parentesco;
  readonly weight: number;
  readonly height: number;
  readonly phone?: string;
  readonly email?: string;
  readonly address?: string;
  readonly city?: string;
  readonly state?: string;
  readonly occupation?: string;
}

export interface BulkBeneficiaryRowResult {
  readonly rowNumber: number;
  readonly status: 'VALID' | 'ERROR';
  readonly errors: readonly string[];
  readonly warnings: readonly string[];
  readonly beneficiary: ParsedBulkBeneficiary | null;
}

export interface BulkBeneficiaryParseResponse {
  readonly totalRows: number;
  readonly validCount: number;
  readonly errorCount: number;
  readonly rows: readonly BulkBeneficiaryRowResult[];
  readonly validBeneficiaries: readonly ParsedBulkBeneficiary[];
}
