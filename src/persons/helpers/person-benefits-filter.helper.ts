import { MedicalServiceType } from '../../plans/enums/medical-service-type.enum';
import { PersonBenefitItemDto } from '../dto/person-benefits-response.dto';

export interface PersonBenefitsFilterOptions {
  readonly search?: string;
  readonly serviceType?: MedicalServiceType;
  readonly categoryId?: string;
}

/**
 * Filtra los ítems de beneficios de un afiliado por texto (nombre/código),
 * tipo de servicio y categoría, preservando el orden original.
 */
export function filterPersonBenefitItems(
  items: readonly PersonBenefitItemDto[],
  filters: PersonBenefitsFilterOptions = {},
): PersonBenefitItemDto[] {
  const searchTerm = filters.search?.trim().toLowerCase();

  if (!searchTerm && !filters.serviceType && !filters.categoryId) {
    return [...items];
  }

  return items.filter((item) => {
    if (searchTerm) {
      const matchesName = item.medicalServiceName.toLowerCase().includes(searchTerm);
      const matchesCode = item.medicalServiceCode.toLowerCase().includes(searchTerm);
      if (!matchesName && !matchesCode) {
        return false;
      }
    }

    if (filters.serviceType && item.serviceType !== filters.serviceType) {
      return false;
    }

    if (filters.categoryId && item.serviceCategoryId !== filters.categoryId) {
      return false;
    }

    return true;
  });
}
