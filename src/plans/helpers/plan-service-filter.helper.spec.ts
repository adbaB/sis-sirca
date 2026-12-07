import { MedicalServiceType } from '../enums/medical-service-type.enum';
import { PlanService, PlanServiceLimitType } from '../entities/plan-service.entity';
import { filterAndGroupPlanServices, GroupedCategoryServices } from './plan-service-filter.helper';

describe('filterAndGroupPlanServices', () => {
  const buildPlanService = (overrides: {
    id: string;
    code: string;
    name: string;
    serviceType: MedicalServiceType;
    categoryId: string;
    categoryCode: string;
    categoryName: string;
    hasCategory?: boolean;
  }): PlanService =>
    ({
      id: overrides.id,
      planId: 'plan-1',
      medicalServiceId: `ms-${overrides.id}`,
      limitType: PlanServiceLimitType.UNLIMITED,
      limitQuantity: null,
      waitingPeriodDays: 0,
      copayAmount: 0,
      copayPercentage: 0,
      cost: null,
      salePrice: null,
      medicalService: {
        id: `ms-${overrides.id}`,
        code: overrides.code,
        name: overrides.name,
        serviceType: overrides.serviceType,
        categoryId: overrides.categoryId,
        category:
          overrides.hasCategory === false
            ? undefined
            : {
                id: overrides.categoryId,
                code: overrides.categoryCode,
                name: overrides.categoryName,
                description: null,
              },
      },
    }) as unknown as PlanService;

  const sampleServices: PlanService[] = [
    buildPlanService({
      id: 'ps-1',
      code: 'CONS-GEN',
      name: 'Consulta Medicina General',
      serviceType: MedicalServiceType.CONSULTA,
      categoryId: 'cat-cons',
      categoryCode: 'CAT-CONS',
      categoryName: 'Consultas',
    }),
    buildPlanService({
      id: 'ps-2',
      code: 'LAB-HEM',
      name: 'Hematología Completa',
      serviceType: MedicalServiceType.LABORATORIO,
      categoryId: 'cat-lab',
      categoryCode: 'CAT-LAB',
      categoryName: 'Laboratorio',
    }),
    buildPlanService({
      id: 'ps-3',
      code: 'IMG-RX',
      name: 'Rayos X de Tórax',
      serviceType: MedicalServiceType.IMAGEN,
      categoryId: 'cat-img',
      categoryCode: 'CAT-IMG',
      categoryName: 'Imágenes',
    }),
  ];

  it('should filter by search matching service name or code case-insensitively', () => {
    const byName = filterAndGroupPlanServices(sampleServices, {
      search: 'hemato',
    }) as PlanService[];
    expect(byName.map((s) => s.id)).toEqual(['ps-2']);

    const byCode = filterAndGroupPlanServices(sampleServices, {
      search: '  img-rx ',
    }) as PlanService[];
    expect(byCode.map((s) => s.id)).toEqual(['ps-3']);
  });

  it('should filter by serviceType', () => {
    const result = filterAndGroupPlanServices(sampleServices, {
      serviceType: MedicalServiceType.CONSULTA,
    }) as PlanService[];

    expect(result.map((s) => s.id)).toEqual(['ps-1']);
  });

  it('should filter by categoryId', () => {
    const result = filterAndGroupPlanServices(sampleServices, {
      categoryId: 'cat-lab',
    }) as PlanService[];

    expect(result.map((s) => s.id)).toEqual(['ps-2']);
  });

  it('should apply combined filters and return grouped categories when grouped is true', () => {
    const extraLab = buildPlanService({
      id: 'ps-4',
      code: 'LAB-GLI',
      name: 'Glicemia Basal',
      serviceType: MedicalServiceType.LABORATORIO,
      categoryId: 'cat-lab',
      categoryCode: 'CAT-LAB',
      categoryName: 'Laboratorio',
    });

    const result = filterAndGroupPlanServices([...sampleServices, extraLab], {
      grouped: true,
      serviceType: MedicalServiceType.LABORATORIO,
      categoryId: 'cat-lab',
      search: 'gli',
    }) as GroupedCategoryServices[];

    expect(result).toHaveLength(1);
    expect(result[0].category).toEqual({
      id: 'cat-lab',
      code: 'CAT-LAB',
      name: 'Laboratorio',
      description: null,
    });
    expect(result[0].services.map((s) => s.id)).toEqual(['ps-4']);
  });

  it('should skip services without category when grouping', () => {
    const noCat = buildPlanService({
      id: 'ps-nocat',
      code: 'OTR-1',
      name: 'Otro Servicio',
      serviceType: MedicalServiceType.OTRO,
      categoryId: 'cat-none',
      categoryCode: 'NONE',
      categoryName: 'None',
      hasCategory: false,
    });

    const result = filterAndGroupPlanServices([noCat, sampleServices[0]], {
      grouped: true,
    }) as GroupedCategoryServices[];

    expect(result).toHaveLength(1);
    expect(result[0].category.id).toBe('cat-cons');
  });
});
