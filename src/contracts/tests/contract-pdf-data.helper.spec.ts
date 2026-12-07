import { TypeIdentityCard } from '../../persons/entities/person.entity';
import { PersonRole } from '../entities/contract-person.entity';
import { Contract } from '../entities/contract.entity';
import { ContractType } from '../enums/contract-type.enum';
import {
  buildContractPdfTemplateData,
  resolveContractTemplateName,
} from '../helpers/contract-pdf-data.helper';

describe('contract-pdf-data.helper', () => {
  describe('resolveContractTemplateName', () => {
    it('returns contract-corporate when contractType is CORPORATE', () => {
      const contract = { contractType: ContractType.CORPORATE } as Contract;
      expect(resolveContractTemplateName(contract, undefined)).toBe('contract-corporate');
    });

    it('returns contract-corporate when titular has typeIdentityCard J or G even if contractType defaults to INDIVIDUAL', () => {
      const contract = { contractType: ContractType.INDIVIDUAL } as Contract;
      expect(
        resolveContractTemplateName(contract, {
          person: { typeIdentityCard: TypeIdentityCard.J },
        } as unknown as Contract['contractPersons'][0]),
      ).toBe('contract-corporate');
      expect(
        resolveContractTemplateName(contract, {
          person: { typeIdentityCard: TypeIdentityCard.G },
        } as unknown as Contract['contractPersons'][0]),
      ).toBe('contract-corporate');
    });

    it('returns contract-affiliation for INDIVIDUAL contracts with natural titular', () => {
      const contract = { contractType: ContractType.INDIVIDUAL } as Contract;
      expect(
        resolveContractTemplateName(contract, {
          person: { typeIdentityCard: TypeIdentityCard.V },
        } as unknown as Contract['contractPersons'][0]),
      ).toBe('contract-affiliation');
    });
  });

  describe('buildContractPdfTemplateData', () => {
    it('builds corporate template data with cutoffDay, retentionPercentageFormatted, and no biometric titular fields required', () => {
      const corpContract = {
        id: 'c-corp',
        code: 'SIR-001-00999',
        contractType: ContractType.CORPORATE,
        cutoffDay: 10,
        retentionPercentage: 2.5,
        affiliationDate: new Date('2026-10-01'),
        startDate: new Date('2026-10-01'),
        expirationDate: new Date('2027-10-01'),
        advisor: { code: 'ADV-09', name: 'Luis Asesor' },
        contractPersons: [
          {
            id: 'cp-titular',
            role: PersonRole.TITULAR,
            isBillingOwner: true,
            person: {
              id: 'p-corp',
              name: 'Constructora Norte C.A.',
              typeIdentityCard: TypeIdentityCard.J,
              identityCard: '301234567',
              legalRepresentative: 'Carlos Méndez',
              address: 'Zona Industrial',
            },
          },
          {
            id: 'cp-ben-1',
            role: PersonRole.AFILIADO,
            relationship: 'OTRO',
            plan: { id: 'pl-1', name: 'Plan Salud', coverage: 5000, amount: 40 },
            person: {
              id: 'p-ben-1',
              name: 'Pedro Empleado',
              typeIdentityCard: TypeIdentityCard.V,
              identityCard: '19111222',
              birthDate: new Date('1990-01-01'),
              gender: true,
              weight: 75,
              height: 1.78,
            },
          },
        ],
      } as unknown as Contract;

      const data = buildContractPdfTemplateData(corpContract, 'data:image/png;base64,abc');

      expect(data.contractType).toBe(ContractType.CORPORATE);
      expect(data.cutoffDay).toBe(10);
      expect(data.retentionPercentageFormatted).toBe('2.50');
      expect(data.hasRetention).toBe(true);
      expect(data.titular.legalRepresentative).toBe('Carlos Méndez');
      expect(data.titular.birthDateFormatted).toBe('-');
      expect(data.titularRow).toBeNull();
      expect(data.beneficiaries).toHaveLength(1);
      expect(data.beneficiaries[0].monthlyCost).toBe('40.00');
      expect(data.totalBeneficiariesCount).toBe(1);
      expect(data.totalMonthlyAmountFormatted).toBe('40.00');
    });
  });
});
