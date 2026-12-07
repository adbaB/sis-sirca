# Plan de Implementación — Fase 1: Core de Inventario Médico

- **Fecha**: 2026-11-23
- **Spec de Referencia**: `docs/superpowers/specs/2026-11-23-medical-inventory-design.md`
- **Ramas**: `eventuality-emergency` (`sis-sirca`) y `add-eventualities` (`sirca-front-app`)

---

## Tareas Backend (`sis-sirca`)

1. **Entidades TypeORM (`src/inventory/entities/`)**:
   - `inventory-category.entity.ts` (`InventoryCategory`, `InventoryCategoryScope`)
   - `inventory-product.entity.ts` (`InventoryProduct`, `InventoryProductType`)
   - `inventory-product-variant.entity.ts` (`InventoryProductVariant`, `IngredientConcentrationItem`)
   - `inventory-batch.entity.ts` (`InventoryBatch`, `InventoryBatchStatus`)
   - `inventory-movement.entity.ts` (`InventoryMovement`, `InventoryMovementType`)
2. **Migración PostgreSQL (`src/database/migrations/1793500000000-CreateMedicalInventoryTables.ts`)**:
   - Creación de las 5 tablas, índices de FK, índices únicos parciales (`WHERE "deleted_at" IS NULL`), constraints `CHECK`, permisos RBAC y categorías semilla.
3. **Helpers Puros con TDD (`src/inventory/helpers/inventory-domain.helper.ts` + `.spec.ts`)**:
   - Sanitización y normalización de principios activos combinados (`sanitizeActiveIngredients`, `buildNormalizedIngredientsKey`).
   - Consolidación de concentración combinada (`resolveConcentrationLabel`).
   - Asignación de lotes por algoritmo FEFO (`allocateFefoBatches`).
   - Semáforo de vencimiento (`classifyExpirationStatus`).
4. **DTOs (`src/inventory/dto/`)**:
   - `inventory-category.dto.ts`, `create-inventory-product.dto.ts`, `update-inventory-product.dto.ts`, `inventory-stock.dto.ts`.
5. **Servicios (`src/inventory/services/`) + Pruebas Unitarias (`.spec.ts`)**:
   - `inventory-categories.service.ts`
   - `inventory-stock.service.ts`
   - `inventory-products.service.ts`
6. **Controladores y Módulo (`src/inventory/`)**:
   - `controllers/inventory-products.controller.ts`
   - `controllers/inventory-stock.controller.ts`
   - `inventory.module.ts` y registro en `src/app.module.ts`.

---

## Tareas Frontend (`sirca-front-app`)

1. **Contratos de Tipos y Hook**:
   - Ampliar `lib/types.ts` con tipos, enums y payloads del inventario.
   - Crear `hooks/useInventory.ts`.
2. **Navegación**:
   - Incorporar enlace a `/dashboard/inventario` en `components/dashboard/Sidebar.tsx`.
3. **Módulo Visual (`/dashboard/inventario`)**:
   - `app/dashboard/inventario/page.tsx`
   - `components/dashboard/inventory/InventoryManager.tsx` (KPIs + 4 pestañas)
   - `components/dashboard/inventory/InventoryProductFormModal.tsx` (panel dinámico de creación/edición con principios activos combinados, variantes, código alternativo, factor global y lote inicial)
   - `components/dashboard/inventory/InventoryProductsList.tsx`
   - `components/dashboard/inventory/InventoryBatchesList.tsx`
   - `components/dashboard/inventory/InventoryMovementsList.tsx`
   - `components/dashboard/inventory/InventoryCategoriesList.tsx` y `InventoryCategoryFormModal.tsx`
   - `components/dashboard/inventory/InventoryBatchEntryModal.tsx` y `InventoryStockExitModal.tsx`
