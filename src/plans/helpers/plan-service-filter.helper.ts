import { PlanService } from '../entities/plan-service.entity';
import { MedicalServiceType } from '../enums/medical-service-type.enum';

export interface GroupedCategoryServices {
  category: {
    id: string;
    code: string;
    name: string;
    description?: string | null;
  };
  services: PlanService[];
}

export interface PlanServiceFilterOptions {
  readonly grouped?: boolean;
  readonly search?: string;
  readonly serviceType?: MedicalServiceType;
  readonly categoryId?: string;
}

/**
 * Filtra servicios de un plan por texto (nombre/código), tipo y categoría,
 * y opcionalmente los agrupa por categoría.
 */
export function filterAndGroupPlanServices(
  services: readonly PlanService[],
  options: PlanServiceFilterOptions = {},
): PlanService[] | GroupedCategoryServices[] {
  const searchTerm = options.search?.trim().toLowerCase();

  const filtered = services.filter((ps) => {
    const ms = ps.medicalService;
    if (searchTerm) {
      const name = (ms?.name ?? '').toLowerCase();
      const code = (ms?.code ?? '').toLowerCase();
      if (!name.includes(searchTerm) && !code.includes(searchTerm)) {
        return false;
      }
    }
    if (options.serviceType && ms?.serviceType !== options.serviceType) {
      return false;
    }
    if (options.categoryId) {
      const resolvedCategoryId = ms?.categoryId ?? ms?.category?.id;
      if (resolvedCategoryId !== options.categoryId) {
        return false;
      }
    }
    return true;
  });

  if (!options.grouped) {
    return filtered;
  }

  const categoryMap = new Map<string, GroupedCategoryServices>();

  for (const ps of filtered) {
    const category = ps.medicalService?.category;
    if (!category) {
      continue;
    }

    if (!categoryMap.has(category.id)) {
      categoryMap.set(category.id, {
        category: {
          id: category.id,
          code: category.code,
          name: category.name,
          description: category.description,
        },
        services: [],
      });
    }

    categoryMap.get(category.id)!.services.push(ps);
  }

  return Array.from(categoryMap.values());
}
