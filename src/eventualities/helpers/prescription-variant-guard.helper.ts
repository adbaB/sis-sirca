import { EntityManager, In } from 'typeorm';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { InventoryProductType } from '../../inventory/entities/inventory-product.entity';
import { InventoryProductVariant } from '../../inventory/entities/inventory-product-variant.entity';
import { TreatmentItemDto } from '../dto/save-aps-consultation-items.dto';
import { TreatmentApplicationMode } from '../entities/eventuality-treatment-item.entity';

function buildVariantDisplayName(variant: InventoryProductVariant): string {
  const baseName = variant.product?.name?.trim() || '';
  const spec = variant.concentration?.trim() || variant.sizeOrGauge?.trim() || '';
  return [baseName, spec].filter(Boolean).join(' ').trim();
}

/**
 * Valida que todo medicamento vinculado al catálogo SIRCA sea de tipo `MEDICAMENTO`,
 * exige vínculo al catálogo para órdenes de Enfermería SIRCA (`NURSING_ORDER`) y normaliza
 * nombre, presentación y vía desde el catálogo en esas órdenes.
 */
export async function validateAndNormalizeTreatmentItemsInTx(
  em: EntityManager,
  items: readonly TreatmentItemDto[],
): Promise<TreatmentItemDto[]> {
  if (items.length === 0) return [];

  for (const item of items) {
    const isNursing = item.applicationMode === TreatmentApplicationMode.NURSING_ORDER;
    if (isNursing && !item.inventoryVariantId) {
      throw new InvalidDomainOperationException(
        'Los tratamientos de Enfermería SIRCA deben seleccionarse obligatoriamente del catálogo de medicamentos.',
      );
    }
    if (!isNursing) {
      if (!item.dosage?.trim() || !item.frequency?.trim() || !item.duration?.trim()) {
        throw new InvalidDomainOperationException(
          'Dosis, frecuencia y duración son obligatorias para los medicamentos de récipe ambulatorio.',
        );
      }
    }
  }

  const variantIds = Array.from(
    new Set(
      items
        .map((i) => i.inventoryVariantId)
        .filter((id): id is string => Boolean(id && id.trim().length > 0)),
    ),
  );

  if (variantIds.length === 0) {
    return items.map((item) => ({
      ...item,
      inventoryVariantId: undefined,
    }));
  }

  const variants = await em.getRepository(InventoryProductVariant).find({
    where: { id: In(variantIds) },
    relations: { product: true },
  });
  const variantMap = new Map(variants.map((v) => [v.id, v]));

  return items.map((item) => {
    const variantId = item.inventoryVariantId?.trim() || undefined;
    if (!variantId) {
      return { ...item, inventoryVariantId: undefined };
    }

    const variant = variantMap.get(variantId);
    if (!variant || variant.isActive === false) {
      throw new InvalidDomainOperationException(
        'El medicamento seleccionado del catálogo no existe o se encuentra inactivo.',
      );
    }

    if (variant.product?.productType !== InventoryProductType.MEDICAMENTO) {
      throw new InvalidDomainOperationException(
        'En el récipe médico y órdenes de enfermería solo se permiten medicamentos (no material médico).',
      );
    }

    if (item.applicationMode === TreatmentApplicationMode.NURSING_ORDER) {
      const catalogName = buildVariantDisplayName(variant) || item.medicationName;
      return {
        ...item,
        inventoryVariantId: variant.id,
        medicationName: catalogName,
        presentation: variant.presentation ?? item.presentation,
        administrationRoute: variant.administrationRoute ?? item.administrationRoute,
        dosage: null,
        frequency: null,
        duration: null,
      };
    }

    return {
      ...item,
      inventoryVariantId: variant.id,
    };
  });
}
