# Plan de Implementación — Bloque 2: Inventario Avanzado, Panel de Enfermería, Órdenes de Tratamiento y Descuento en Eventualidades

- **Fecha:** 2026-11-26
- **Spec de referencia:** [2026-11-26-bloque2-inventario-enfermeria-tratamientos-design.md](../specs/2026-11-26-bloque2-inventario-enfermeria-tratamientos-design.md)
- **Estándares obligatorios:** [`AGENTS.md`](../../../AGENTS.md), [`GLOSSARY.md`](../../../GLOSSARY.md), `.agents/skills/sirca-module-blueprint/SKILL.md`, `.agents/skills/tdd/SKILL.md`, `.agents/skills/code-review-excellence/SKILL.md`.

---

## 1. Resumen de Fases, Migraciones y Paralelización en Swarm (Hydrogen)

### 1.1. Migraciones en Orden Estricto
1. `1793700000000-CreateInventoryAdjustmentTables.ts` (Fase 2A)
2. `1793710000000-AddInventoryLinkToEventualityItemsAndDetails.ts` (Fase 2B)
3. `1793720000000-CreateTreatmentApplicationOrdersAndNursingRole.ts` (Fase 2C)

### 1.2. Mapa de Slices Paralelizables (`gemini-4-hydrogen-high` · `workspace:"share"`)

| Slice | Fase | Repo | Propiedad Exclusiva de Archivos | Dependencias |
| :--- | :--- | :--- | :--- | :--- |
| **H2A-BE** | 2A | `sis-sirca` | `1793700000000-*`, `src/inventory/**`, `src/pdf/templates/inventory-adjustment.hbs` | Bloque 1 estabilizado |
| **H2A-FE** | 2A | `sirca-front-app` | `hooks/useInventory.ts`, `components/dashboard/inventory/**` (excepto `InventoryVariantPicker.tsx`), `lib/types.ts` (sección Inventario) | Contratos API Fase 2A |
| **H2B-BE** | 2B | `sis-sirca` | `1793710000000-*`, `src/eventualities/entities/eventuality-treatment-item.entity.ts`, `eventuality-extraction-detail.entity.ts`, `dto/dispatch-eventuality-inventory.dto.ts`, `helpers/eventuality-inventory.helper.*`, `services/eventuality-inventory.service.*`, `controllers/eventuality-inventory.controller.ts`, ajuste en `EventualityFinalizationService.updateExtractionDetails` y `prescription.hbs` | H2A-BE (`deductStockFefoWithinTransaction`) |
| **H2C-BE** | 2C | `sis-sirca` | `1793720000000-*`, `src/nursing/**`, `src/pdf/templates/treatment-application-order.hbs`, registro en `app.module.ts` y hook `syncOrderFromConsultation` en `eventualities.module.ts` / `EventualityClinicalAttentionService.saveApsConsultation` | H2A-BE + H2B-BE (entidades de eventualidad extendidas) |
| **H2B-FE** | 2B | `sirca-front-app` | `components/dashboard/inventory/InventoryVariantPicker.tsx`, `components/dashboard/medical/aps-workspace/*`, `components/dashboard/eventualities/EventualityInventoryDispatchModal.tsx`, `EventualityInventoryReturnModal.tsx`, `EventualityDetailsPage.tsx`, `hooks/useEventualities.ts` | H2B-BE |
| **H2C-FE** | 2C | `sirca-front-app` | `next.config.ts` (rewrite `/nursing/:path*`), `app/dashboard/enfermeria/page.tsx`, `hooks/useNursing.ts`, `components/dashboard/nursing/**`, `components/dashboard/eventualities/CreateTreatmentOrderModal.tsx`, `components/dashboard/Sidebar.tsx` | H2C-BE + `InventoryVariantPicker.tsx` |

> **Regla anti-colisión:** `H2A-FE`, `H2B-FE` y `H2C-FE` no deben editar `lib/types.ts` ni `Sidebar.tsx` simultáneamente sin `workspace:"share"` y merge ordenado en el coordinador, o bien se concentran los tipos de `lib/types.ts` al inicio de cada oleada.

---

## 2. Fase 2A — Core Inventario Avanzado y Documento de Ajuste (`AJU-YYYY-NNNN`)

### Paso 2A.1 — Migración y Entidades (`sis-sirca`)
- **Crear:** `src/database/migrations/1793700000000-CreateInventoryAdjustmentTables.ts`
  - Actualizar `CHK_inv_movements_type` añadiendo `'ENTRY_RETURN'`, `'QUARANTINE_IN'`, `'QUARANTINE_OUT'`.
  - Crear índice `IDX_inv_movements_created_type` en `inventory_movements(created_at DESC, movement_type)`.
  - Crear `inventory_adjustment_documents` e `inventory_adjustment_items` con sus FKs, índices explícitos y `CHECK` constraints (`up` y `down` completos e idempotentes).
- **Actualizar:** `src/inventory/entities/inventory-movement.entity.ts` (añadir enum `ENTRY_RETURN`, `QUARANTINE_IN`, `QUARANTINE_OUT` y actualizar `@Check`).
- **Crear:**
  - `src/inventory/entities/inventory-adjustment-document.entity.ts`
  - `src/inventory/entities/inventory-adjustment-item.entity.ts`

### Paso 2A.2 — TDD Helper Puro y DTOs (`sis-sirca`)
- **TDD Red → Green:**
  - Crear `src/inventory/helpers/inventory-adjustment.helper.spec.ts` y `src/inventory/helpers/inventory-adjustment.helper.ts`:
    - Validar `computeAdjustmentLineMetrics(direction, theoreticalStock, physicalStock, explicitUnitCost)`: verifica `physicalStock >= 0`, `deltaQuantity > 0`, coherencia de dirección (`POSITIVE => physical > theoretical`, `NEGATIVE => physical < theoretical`), redondeo `roundQuantity` / `roundMoney`.
    - Validar `summarizeAdjustmentDocument(lines)` para `totalPositiveUnits`, `totalNegativeUnits` y `netCostImpact` firmado.
- **Crear DTOs (`<= 140L`, `class`, `@ApiProperty`, `@Transform`):**
  - `src/inventory/dto/query-inventory-movements.dto.ts` (extiende `PaginationQueryDto`)
  - `src/inventory/dto/update-batch-status.dto.ts`
  - `src/inventory/dto/create-inventory-adjustment.dto.ts`

### Paso 2A.3 — Servicios, PDF y Controladores (`sis-sirca`)
- **Extraer lecturas a `src/inventory/services/inventory-stock-query.service.ts`** (`<= 180L`, 3 deps) + actualizar `InventoryProductsController` (para `getKpis`) e `InventoryStockController`:
  - `findBatches(variantId?)`, `findMovementsPaginated(query: QueryInventoryMovementsDto)`, `findAvailableVariants(search, productType, includeOutOfStock)`, `getKpiSummary()`.
- **Actualizar `src/inventory/services/inventory-stock.service.ts`** (mantener `<= 240L`, 4 deps, solo escrituras):
  - `updateBatchStatus(batchId, dto, userId)` con `@Transactional()` y `pessimistic_write` sobre variante y lote (`ACTIVE ↔ QUARANTINE`, `* -> EXPIRED`).
  - `deductStockFefoWithinTransaction(em, params)` reutilizable dentro de transacciones ALS externas.
- **Crear `src/inventory/services/inventory-adjustments.service.ts`** (`<= 240L`) + `src/inventory/services/inventory-adjustments.service.spec.ts`:
  - `createAndApplyAdjustment(dto, userId)`: `@Transactional()`, bloquea variantes por ID ascendente (`pessimistic_write`), genera `AJU-YYYY-NNNN` con `allocateSequentialCode`, aplica entradas (`batchId` o nuevo lote) y salidas (lote o FEFO generando 1 ítem por lote asignado), escribe `inventory_movements` (`ENTRY_ADJUSTMENT` / `EXIT_ADJUSTMENT`) y persiste el documento.
  - `findAll(query)` paginado y `findOne(id)`.
- **Crear `src/pdf/templates/inventory-adjustment.hbs`** y `src/inventory/services/inventory-pdf.service.ts` (`<= 120L`).
- **Actualizar / Crear Controladores (`ParseUUIDPipe`, `@RequirePermissions`):**
  - Actualizar `src/inventory/controllers/inventory-stock.controller.ts` (`PATCH batches/:id/status`, `GET variants/available`, `GET movements` paginado) e `inventory-products.controller.ts` (delegar `getKpis()` a `InventoryStockQueryService`).
  - Crear `src/inventory/controllers/inventory-adjustments.controller.ts` (`@Controller('inventory')`).
  - Registrar nuevas entidades, `InventoryStockQueryService`, `InventoryAdjustmentsService`, `InventoryPdfService` y controlador en `src/inventory/inventory.module.ts`.
- **Verificación Backend 2A:**
  - `npx vitest run src/inventory/`
  - `npm run check-types`
  - `npm run audit:lines`

### Paso 2A.4 — Frontend Inventario Avanzado y Ajustes (`sirca-front-app`)
- **Actualizar `lib/types.ts`:** `PaginatedInventoryMovements`, `QueryInventoryMovementsParams`, `InventoryAdjustmentDocument`, `InventoryAdjustmentItem`, `CreateInventoryAdjustmentDto`, `AvailableInventoryVariant`, actualización de `InventoryMovementType`.
- **Actualizar `hooks/useInventory.ts`:** recarga selectiva (`refreshProducts`, `refreshBatches`, `refreshMovements`, `refreshCategories`, `refreshKpis`, `refreshAdjustments`), estado de paginación/filtros de movimientos, métodos `updateBatchStatus`, `createInventoryAdjustment`, `downloadAdjustmentPdf`.
- **Crear / Actualizar UI (`components/dashboard/inventory/`):**
  - `InventoryBatchStatusModal.tsx` y botón de estado en `InventoryBatchesList.tsx`.
  - Filtros servidor + paginación en `InventoryMovementsList.tsx`.
  - `InventoryAdjustmentsList.tsx` y `InventoryAdjustmentModal.tsx`.
  - Nueva pestaña `'adjustments'` en `InventoryManager.tsx`.
- **Verificación Frontend 2A:** `pnpm exec tsc --noEmit`.

---

## 3. Fase 2B — Conexión Inventario ↔ Médicos y Descuento en Eventualidades

### Paso 3B.1 — Migración y Entidades (`sis-sirca`)
- **Crear:** `src/database/migrations/1793710000000-AddInventoryLinkToEventualityItemsAndDetails.ts`
  - Columnas en `eventuality_treatment_items`: `inventory_variant_id`, `application_mode`, `quantity_requested` + FK, índice y CHECKs.
  - Columnas en `eventuality_extraction_details`: `source_type`, `inventory_variant_id`, `inventory_movement_id`, `returned_quantity`, `return_movement_id`, `returned_at`, `returned_by_user_id`, `return_reason` + FKs, índices, CHECKs y backfill de `source_type`.
- **Actualizar entidades y DTOs:**
  - `src/eventualities/entities/eventuality-treatment-item.entity.ts` (añadir enum `TreatmentApplicationMode`)
  - `src/eventualities/entities/eventuality-extraction-detail.entity.ts` (añadir enum `ExtractionSourceType`)
  - `src/eventualities/dto/save-aps-consultation.dto.ts` (añadir `inventoryVariantId?`, `applicationMode?`, `quantityRequested?` en `TreatmentItemDto`)
  - Crear `src/eventualities/dto/dispatch-eventuality-inventory.dto.ts` (`DispatchEventualityInventoryDto`, `ReturnEventualityInventoryDto`).

### Paso 3B.2 — TDD Helper, Servicio y Controlador de Eventualidad-Inventario (`sis-sirca`)
- **TDD Red → Green:**
  - Crear `src/eventualities/helpers/eventuality-inventory.helper.spec.ts` y `src/eventualities/helpers/eventuality-inventory.helper.ts`:
    - `resolveInventoryChargePricing({ unitCost, variantSalePrice, appliedFactor, isCoveredByPolicy, quantity })`
    - `computeProportionalReturnAmounts({ detailQuantity, alreadyReturned, returnQuantity, totalCost, calculatedSalePrice })`
    - `assertEventualityAllowsInventoryDispatch(status)`
- **Crear `src/eventualities/services/eventuality-inventory.service.ts`** (`<= 230L`, 4 deps) + `src/eventualities/services/eventuality-inventory.service.spec.ts`:
  - `dispatchFromInventory(eventualityId, dto, userId)` (`@Transactional()`, `pessimistic_write`, FEFO `EXIT_EVENTUALITY`, inserta `EventualityExtractionDetail` con `sourceType = SIRCA_INVENTORY`, ajusta cobertura con `updateLockedCoverageWithCap`).
  - `returnToInventory(eventualityId, detailId, dto, userId)` (`@Transactional()`, `pessimistic_write`, valida `sourceType === SIRCA_INVENTORY`, reintegra stock en `InventoryBatch` original y `variant.currentStock`, registra `ENTRY_RETURN`, ajusta `returnedQuantity`/`totalCost`/`calculatedSalePrice` y libera cobertura proporcional).
- **Actualizar `EventualityFinalizationService.updateExtractionDetails` (sub-servicio de Bloque 1; NO tocar `eventualities.service.ts`):**
  - Preservar intactas las filas existentes con `sourceType === SIRCA_INVENTORY` al editar/eliminar filas `OCR`/`MANUAL`, recalculando el total de la eventualidad incluyendo los renglones `SIRCA_INVENTORY` activos. Añadir test unitario en `eventuality-finalization.service.spec.ts`.
- **Actualizar `EventualityClinicalAttentionService.saveApsConsultation` (sub-servicio de Bloque 1; NO tocar `eventualities.service.ts`):**
  - Persistir `inventoryVariantId`, `applicationMode` y `quantityRequested` en `EventualityTreatmentItem`.
- **Actualizar `src/pdf/templates/prescription.hbs` y `EventualityPdfService.generatePrescriptionPdf`:**
  - Etiquetar claramente ítems `NURSING_ORDER` ("Aplicación en Enfermería SIRCA") frente a `AMBULATORY_RECIPE`.
- **Crear `src/eventualities/controllers/eventuality-inventory.controller.ts`** (`@Controller('eventualities')`) y registrar `InventoryModule` + nuevos providers/controller en `src/eventualities/eventualities.module.ts`.
- **Verificación Backend 2B:**
  - `npx vitest run src/eventualities/`
  - `npm run check-types`

### Paso 3B.3 — Frontend Conexión Inventario en Médicos y Eventualidades (`sirca-front-app`)
- **Crear `components/dashboard/inventory/InventoryVariantPicker.tsx`** (buscador debounce contra `GET /inventory/variants/available`, muestra stock en vivo, concentración/calibre y alerta de vencimiento próximo).
- **Actualizar `lib/types.ts`:** extender `TreatmentItemInput`, `EventualityExtractionDetail`, añadir `DispatchEventualityInventoryPayload` y `ReturnEventualityInventoryPayload`.
- **Actualizar `components/dashboard/medical/aps-workspace/ApsPrescriptionTab.tsx` y `useApsConsultationForm.ts`:**
  - Selector de variante SIRCA con opción explícita de texto libre.
  - Selector de modalidad (`AMBULATORY_RECIPE` | `NURSING_ORDER`) y `quantityRequested`.
- **Actualizar `hooks/useEventualities.ts` y `components/dashboard/eventualities/`:**
  - Métodos `dispatchEventualityInventory` y `returnEventualityInventory`.
  - Crear `EventualityInventoryDispatchModal.tsx` y `EventualityInventoryReturnModal.tsx`.
  - En `EventualityDetailsPage.tsx`: botón **"Despachar desde Inventario SIRCA"**, badges de origen (`OCR`, `MANUAL`, `SIRCA`), bloqueo de edición inline sobre filas `SIRCA_INVENTORY` y acción **"Devolver"** que abre `EventualityInventoryReturnModal`.
- **Verificación Frontend 2B:** `pnpm exec tsc --noEmit`.

---

## 4. Fase 2C — Orden de Aplicación de Tratamiento y Panel de Enfermería

### Paso 4C.1 — Migración RBAC y Tablas de Enfermería (`sis-sirca`)
- **Crear:** `src/database/migrations/1793720000000-CreateTreatmentApplicationOrdersAndNursingRole.ts`
  - Crear tablas `treatment_application_orders`, `treatment_application_order_items`, `treatment_application_materials` con todos sus FKs, índices explícitos y `CHECK` constraints.
  - Sembrar permisos `read:nursing`, `apply:treatments`, `create:treatment-orders`, rol `Enfermería`, y asignaciones en `role_permissions` (`admin`, `Enfermería`, `Medico`, `Medico Consultas`, `Medico Auditor`).
- **Crear Entidades (`src/nursing/entities/`):**
  - `treatment-application-order.entity.ts`
  - `treatment-application-order-item.entity.ts`
  - `treatment-application-material.entity.ts`

### Paso 4C.2 — TDD Helper, Servicios, PDF y Controlador de Enfermería (`sis-sirca`)
- **TDD Red → Green:**
  - Crear `src/nursing/helpers/nursing-treatment.helper.spec.ts` y `src/nursing/helpers/nursing-treatment.helper.ts`:
    - Transiciones válidas (`PENDING -> IN_PROGRESS | CANCELLED`, `IN_PROGRESS -> APPLIED | CANCELLED`).
    - Validación de `appliedItems` (al menos un ítem o material si no es solo control, `quantityApplied > 0` cuando `isApplied = true`).
    - Cálculo de montos de cobertura por medicamento/material respetando `isCoveredByPolicy` y `salePrice ?? unitCost * factor`.
- **Crear DTOs (`src/nursing/dto/`, `<= 120L`):**
  - `query-nursing-orders.dto.ts`
  - `create-treatment-order.dto.ts`
  - `execute-treatment-order.dto.ts`
  - `cancel-treatment-order.dto.ts`
- **Crear Servicios (`src/nursing/services/`):**
  - `nursing-orders-query.service.ts` (`<= 170L`)
  - `nursing-orders-command.service.ts` (`<= 230L`) + `nursing-orders-command.service.spec.ts` (cubre creación manual y `syncOrderFromConsultation` sin mutar órdenes ya `IN_PROGRESS`/`APPLIED`)
  - `nursing-treatment-execution.service.ts` (`<= 250L`, 4 deps) + `nursing-treatment-execution.service.spec.ts` (cubre descuento FEFO de medicamentos + materiales, creación de `EventualityExtractionDetail` `SIRCA_INVENTORY`, cargo con tope a `ContractCoveragePeriod` en eventualidades abiertas y cerradas, y rechazo de stock insuficiente con rollback atómico)
  - `nursing-pdf.service.ts` (`<= 140L`)
- **Crear Plantilla PDF y Controlador:**
  - `src/pdf/templates/treatment-application-order.hbs`
  - `src/nursing/controllers/nursing-orders.controller.ts` (`<= 150L`, `ParseUUIDPipe`, `@RequirePermissions`)
  - `src/nursing/nursing.module.ts`
- **Integración Final Backend:**
  - Registrar `NursingModule` en `src/app.module.ts` e importarlo en `src/eventualities/eventualities.module.ts`.
  - Conectar `EventualityClinicalAttentionService.saveApsConsultation` (sub-servicio de Bloque 1; NO tocar `eventualities.service.ts`) con `NursingOrdersCommandService.syncOrderFromConsultation(...)` dentro de la misma transacción `@Transactional()` / `EntityManager`.
- **Verificación Backend 2C:**
  - `npx vitest run src/nursing/ src/eventualities/ src/inventory/`

### Paso 4C.3 — Frontend Panel de Enfermería y Emisión de Órdenes (`sirca-front-app`)
- **Actualizar `lib/types.ts`:** `TreatmentApplicationOrder`, `TreatmentApplicationOrderStatus`, `CreateTreatmentOrderPayload`, `ExecuteTreatmentOrderPayload`, `NursingQueueSummary`.
- **Crear `hooks/useNursing.ts`:** `fetchOrders`, `fetchSummary`, `createOrder`, `startOrder`, `executeOrder`, `cancelOrder`, `downloadOrderPdf`.
- **Crear Componentes (`components/dashboard/nursing/`):**
  - `NursingDashboardManager.tsx` (KPIs, filtros por estado/búsqueda, tabla/tarjetas de cola, botón iniciar/aplicar/PDF/cancelar).
  - `NursingOrderExecutionModal.tsx` (checklist de medicamentos con cantidades aplicadas, agregador dinámico de **Materiales Médicos** usando `InventoryVariantPicker`, signos vitales y notas de enfermería).
- **Crear Ruta, Proxy Next.js y Navegación:**
  - Actualizar `next.config.ts` añadiendo el rewrite `{ source: '/nursing/:path*', destination: '${API_BASE_URL}/nursing/:path*' }` para que las peticiones de `useNursing.ts` lleguen al backend sin 404.
  - `app/dashboard/enfermeria/page.tsx` protegida con `PagePermissionGuard` (`anyPermissions: ['read:nursing', 'apply:treatments']`).
  - Añadir ítem `"Enfermería"` en `components/dashboard/Sidebar.tsx`.
- **Integrar Emisión y Descarga de Orden en Médicos y Eventualidades:**
  - `components/dashboard/eventualities/CreateTreatmentOrderModal.tsx` integrado en `EventualityDetailsPage.tsx`.
  - En `ApsConsultationWorkspace.tsx`: mostrar enlace/botón de descarga PDF de la orden de tratamiento generada tras guardar/finalizar consulta cuando existan ítems `NURSING_ORDER`.
- **Verificación Frontend 2C:** `pnpm exec tsc --noEmit`.

---

## 5. Checklist Final de Auditoría y Verificación (Gate de Cierre Bloque 2)

Antes de cerrar el Bloque 2 en el swarm, el Coordinador / `qa-auditor` deberá verificar en verde todos los comandos siguientes sin errores ni advertencias bloqueantes:

### Backend (`c:\Users\User\Proyectos\sirca\sis-sirca`)
1. `npm run check-types` → 0 errores TypeScript.
2. `npm run audit:lines` → Ningún archivo nuevo o editado en `src/inventory/`, `src/nursing/` o `src/eventualities/services/eventuality-inventory.service.ts` supera 300 líneas (servicios) / 250 líneas (controladores) / 150 líneas (DTOs).
3. `npm run test` → 100% de suites nuevas (`inventory-adjustment.helper.spec.ts`, `inventory-adjustments.service.spec.ts`, `eventuality-inventory.helper.spec.ts`, `eventuality-inventory.service.spec.ts`, `nursing-treatment.helper.spec.ts`, `nursing-orders-command.service.spec.ts`, `nursing-treatment-execution.service.spec.ts`) y suites existentes en verde.
4. `npm run build` → compilación NestJS exitosa incluyendo copia de plantillas `.hbs` (`inventory-adjustment.hbs`, `treatment-application-order.hbs`).
5. **Revisión de Código (`AGENTS.md` §8):**
   - Cero `any`, cero `...dto`, cero `@Inject(REQUEST)`, cero `console.log`, cero PHI/diagnósticos en logs.
   - `ParseUUIDPipe` en todos los `:id` / `:detailId`, `pessimistic_write` + `@Transactional()` en todos los flujos de stock/ajustes/enfermería/eventualidades.

### Frontend (`c:\Users\User\Proyectos\sirca\sirca-front-app`)
1. `pnpm exec tsc --noEmit` → 0 errores TypeScript.
2. `pnpm run build` (o `npm run build`) → build de Next.js limpio para `/dashboard/inventario`, `/dashboard/enfermeria`, `/dashboard/medico` y `/dashboard/eventualities/[id]`.
