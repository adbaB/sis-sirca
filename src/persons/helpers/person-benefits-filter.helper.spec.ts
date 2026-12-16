import { MedicalServiceType } from '../../plans/enums/medical-service-type.enum';
import { PersonBenefitItemDto } from '../dto/person-benefits-response.dto';
import { filterPersonBenefitItems } from './person-benefits-filter.helper';

describe('filterPersonBenefitItems', () => {
  const buildItem = (
    overrides: Partial<PersonBenefitItemDto> & {
      medicalServiceId: string;
      medicalServiceCode: string;
      medicalServiceName: string;
      serviceType: MedicalServiceType;
      serviceCategoryId: string;
    },
  ): PersonBenefitItemDto => ({
    planServiceId: `ps-${overrides.medicalServiceId}`,
    serviceCategoryName: 'Categoría',
    limitType: 'UNLIMITED',
    limitQuantity: null,
    usedCount: 0,
    remainingCount: null,
    isLimitExceeded: false,
    waitingPeriodDays: 0,
    remainingWaitingPeriodDays: 0,
    copayAmount: 0,
    copayPercentage: 0,
    status: 'COVERED',
    isCovered: true,
    exclusionReason: null,
    exclusionSource: null,
    effectiveDate: null,
    ...overrides,
  });

  const items: PersonBenefitItemDto[] = [
    buildItem({
      medicalServiceId: 'srv-1',
      medicalServiceCode: 'CONS-01',
      medicalServiceName: 'Consulta Pediátrica',
      serviceType: MedicalServiceType.CONSULTA,
      serviceCategoryId: 'cat-1',
    }),
    buildItem({
      medicalServiceId: 'srv-2',
      medicalServiceCode: 'LAB-01',
      medicalServiceName: 'Perfil Lipídico',
      serviceType: MedicalServiceType.LABORATORIO,
      serviceCategoryId: 'cat-2',
    }),
    buildItem({
      medicalServiceId: 'srv-3',
      medicalServiceCode: 'IMG-01',
      medicalServiceName: 'Ecosonograma Abdominal',
      serviceType: MedicalServiceType.IMAGEN,
      serviceCategoryId: 'cat-3',
    }),
  ];

  it('should return all items in original order when no filters are given', () => {
    const result = filterPersonBenefitItems(items);
    expect(result.map((item) => item.medicalServiceId)).toEqual(['srv-1', 'srv-2', 'srv-3']);
  });

  it('should filter by search matching name or code case-insensitively', () => {
    expect(
      filterPersonBenefitItems(items, { search: 'lipí' }).map((i) => i.medicalServiceId),
    ).toEqual(['srv-2']);
    expect(
      filterPersonBenefitItems(items, { search: '  img-01 ' }).map((i) => i.medicalServiceId),
    ).toEqual(['srv-3']);
  });

  it('should filter by serviceType', () => {
    const result = filterPersonBenefitItems(items, {
      serviceType: MedicalServiceType.CONSULTA,
    });
    expect(result.map((i) => i.medicalServiceId)).toEqual(['srv-1']);
  });

  it('should filter by categoryId and combined criteria preserving order', () => {
    const extraLab = buildItem({
      medicalServiceId: 'srv-4',
      medicalServiceCode: 'LAB-02',
      medicalServiceName: 'Perfil Renal',
      serviceType: MedicalServiceType.LABORATORIO,
      serviceCategoryId: 'cat-2',
    });

    const result = filterPersonBenefitItems([...items, extraLab], {
      serviceType: MedicalServiceType.LABORATORIO,
      categoryId: 'cat-2',
      search: 'perfil',
    });

    expect(result.map((i) => i.medicalServiceId)).toEqual(['srv-2', 'srv-4']);
  });
});
