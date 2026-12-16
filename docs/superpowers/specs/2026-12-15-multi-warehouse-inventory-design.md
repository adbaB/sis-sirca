# Especificación de Diseño — Gestión Multi-Almacén de Inventario Médico (Almacén Principal, Almacén de Enfermería, Transferencias y Permisos por Capacidad)

- **Fecha:** 2026-12-15
- **Estado:** Especificación Formal para Revisión y Aprobación
- **Repositorios / Worktrees:** `gestion_almacenes_alimentarios`
  - **Backend (`sis-sirca`):** `src/inventory/`, `src/nursing/`, `src/eventualities/`, `src/reports/`, `src/pdf/templates/`, `src/database/migrations/`
  - **Frontend (`sirca-front-app`):** `components/dashboard/inventory/`, `components/dashboard/eventualities/`, `components/dashboard/nursing/`, `components/dashboard/medical/aps-workspace/`, `components/dashboard/reports/`, `hooks/`, `lib/`
- **Referencias Normativas:** [`AGENTS.md`](../../../AGENTS.md), [`GLOSSARY.md`](../../../GLOSSARY.md)

> **Nota técnica crítica del repositorio:** `@nestjs/swagger` **NO** está instalado en `sis-sirca/package.json`. Por estándar del proyecto, ningún DTO nuevo o modificado utilizará decoradores de Swagger (`@ApiProperty` / `@ApiPropertyOptional`); se emplearán comentarios JSDoc junto con `class-validator` y `class-transformer`.

---

## 1. Contexto, Objetivos y Arquitectura General

Hasta la fecha, **SIS-SIRCA** administraba el inventario médico (`inventory_product_variants`, `inventory_batches`, `inventory_movements`, `inventory_adjustment_documents`) bajo un único saldo global por variante, sin separación física entre bodegas ni control sobre qué almacén puede despachar hacia eventualidades o aplicar tratamientos en enfermería.

Esta especificación introduce la arquitectura **Multi-Almacén** de extremo a extremo (PostgreSQL, NestJS, PDF/Excel y Next.js) para cumplir con los siguientes objetivos de negocio:

1. **Catálogo Administrable de Almacenes (`inventory_warehouses`) con Banderas de Capacidad Operativa:**
   - Permite crear, consultar, editar y desactivar almacenes, manteniendo un único almacén por defecto (`is_default = true`) y banderas configurables:
     - `allows_dispatch`: habilita o restringe despachos en eventualidades (`EXIT_EVENTUALITY`) y salidas de dispensación (`EXIT_DISPENSATION`).
     - `allows_treatment_application`: habilita o restringe la ejecución de órdenes de aplicación de tratamiento en enfermería (`EXIT_NURSING_APPLICATION`) y determina el stock visible para el médico APS.
   - Sembrado inicial en migración con dos almacenes operativos:
     - **Almacén Principal (`ALM-PRINCIPAL`)**: `is_default = true`, `allows_dispatch = true`, `allows_treatment_application = false`, `is_active = true`. Recibe por defecto compras, ingresos iniciales y el backfill del 100 % de los lotes, movimientos y ajustes existentes.
     - **Almacén de Enfermería (`ALM-ENFERMERIA`)**: `is_default = false`, `allows_dispatch = false`, `allows_treatment_application = true`, `is_active = true`.
   - Toda bandera es editable en el módulo de administración de almacenes (con protección contra desactivación o eliminación si existen lotes con stock activo o si es el almacén por defecto).

2. **Lotes por Almacén + Stock Consolidado Sincronizado (Fuente Única de Verdad):**
   - Cada lote (`InventoryBatch`) pertenece obligatoriamente a un almacén (`warehouse_id NOT NULL`).
   - El stock de una variante dentro de un almacén específico se calcula a partir de la suma de `available_quantity` de sus lotes `ACTIVE` en dicho almacén; `inventory_product_variants.current_stock` permanece como el consolidado global sincronizado atómicamente en cada transacción.
   - `min_stock`, `max_stock` y `storage_location` se mantienen a nivel de variante, con desglose de existencias por almacén (`warehouseStocks`) y filtro global por `warehouseId` en inventario y reportes.

3. **Transferencias Directas Atómicas entre Almacenes (`TRF-YYYY-NNNN`):**
   - Traslado multi-ítem auditable desde un almacén origen a un almacén destino distinto (`source_warehouse_id <> destination_warehouse_id`) dentro de una transacción `@Transactional()` con bloqueo pesimista ordenado.
   - Soporta selección automática **FEFO** (excluyendo lotes vencidos) o selección explícita de lote origen (`sourceBatchId`).
   - Descuenta en origen (`TRANSFER_OUT`) y recarga o clona el lote equivalente en destino (`TRANSFER_IN`) preservando número de lote, marca comercial, fabricante, fecha de vencimiento y costo unitario, manteniendo inalterado el `current_stock` consolidado de la variante.
   - Genera comprobante PDF oficial (`GET /inventory/transfers/:id/pdf`).

4. **Restricción de Capacidades en Despacho, Enfermería y Visibilidad Médica APS:**
   - **Despacho en Eventualidades (`EventualityInventoryService`) y Salidas Directas (`InventoryStockService`):** exigen que el almacén seleccionado esté activo y posea `allows_dispatch = true`. Las devoluciones de eventualidad (`returnToInventory`) retornan automáticamente al lote y almacén original del despacho.
   - **Aplicación de Tratamientos en Enfermería (`NursingTreatmentExecutionService`):** exige que el almacén seleccionado (auto-resuelto si solo existe uno habilitado) esté activo y posea `allows_treatment_application = true`, descontando medicamentos y materiales exclusivamente de los lotes de ese almacén y registrando `warehouse_id` en `treatment_application_orders`.
   - **Visibilidad Segura para Médicos APS (`GET /inventory/variants/available`):** cuando el parámetro `capability=TREATMENT_APPLICATION` está presente **o** cuando el rol del usuario autenticado **no** posee el permiso `read:inventory` (ej. roles `Doctor` o `Enfermería`), el backend fuerza obligatoriamente el cálculo de stock sobre los almacenes activos con `allows_treatment_application = true`. Así, el médico solo ve el stock disponible para aplicación en enfermería.

5. **RBAC Granular y Roles Dedicados:**
   - Se crean los permisos `manage:inventory-warehouses` y `transfer:inventory` (asignados automáticamente a `admin`).
   - Se crean dos roles específicos sembrados vía migración: **`Gestor de Inventario`** y **`Operador de Transferencias`**.

```mermaid
flowchart TD
    subgraph CAT ["1. Catalogo de Almacenes y RBAC"]
        WH["inventory_warehouses<br/>ALM-PRINCIPAL (default, despacho=SI, trat=NO)<br/>ALM-ENFERMERIA (despacho=NO, trat=SI)"]
        RBAC["Roles y Permisos<br/>Gestor de Inventario / Operador de Transferencias<br/>manage:inventory-warehouses · transfer:inventory"]
        WH --- RBAC
    end

    subgraph TRF ["2. Transferencias Directas Atomicas (TRF-YYYY-NNNN)"]
        REQ_T["POST /inventory/transfers<br/>(origen, destino, items FEFO o lote)"] --> LOCK_T["@Transactional() + Lock ordenado<br/>Descuenta lote origen (TRANSFER_OUT)"]
        LOCK_T --> CLONE_T["Recarga o clona lote destino (TRANSFER_IN)<br/>Mismo lote, vencimiento y costo unitario"]
        CLONE_T --> PDF_T["Documento + Comprobante PDF"]
    end

    subgraph OPS ["3. Operacion Segregada por Capacidad"]
        DISP["Despacho Eventualidad / Salida Directa"] -->|"Exige allows_dispatch = true"| FEFO_D["FEFO solo en lotes del almacen elegido<br/>Devolucion retorna al lote/almacen original"]
        NURS["Enfermeria: Aplicar Tratamiento"] -->|"Exige allows_treatment_application = true"| FEFO_N["FEFO solo en almacen de tratamiento<br/>Guarda order.warehouse_id"]
        DOC["Medico APS: Buscar Medicamentos<br/>(sin read:inventory o capability=TREATMENT_APPLICATION)"] -->|"Forzado en backend"| SCOPE["Stock calculado SOLO en almacenes<br/>con allows_treatment_application = true"]
    end

    subgraph REP ["4. Kardex, Ajustes y Reportes"]
        ADJ["Ajustes Fisicos (AJU-YYYY-NNNN)<br/>por warehouse_id"]
        CON["Reporte Consolidado PDF/Excel<br/>+ Kardex filtrable por warehouseId"]
    end
```

---

## 2. Modelo de Datos y Migración Exacta (PostgreSQL & TypeORM)

### 2.1. Migración `1794900000000-CreateInventoryWarehousesAndTransfers.ts`

- **Archivo:** `src/database/migrations/1794900000000-CreateInventoryWarehousesAndTransfers.ts`
- **Clase:** `CreateInventoryWarehousesAndTransfers1794900000000` (estrictamente posterior a `1794800000000-RestrictNursingRolePermissions.ts`).
- **Cambios en `up` (100 % idempotente y sin pérdida de datos):**

1. **Nueva tabla `inventory_warehouses`:**
   - `id` (`uuid PRIMARY KEY DEFAULT uuid_generate_v4()`)
   - `code` (`varchar(40) NOT NULL`)
   - `name` (`varchar(120) NOT NULL`)
   - `description` (`text NULL`)
   - `is_default` (`boolean NOT NULL DEFAULT false`)
   - `allows_dispatch` (`boolean NOT NULL DEFAULT false`)
   - `allows_treatment_application` (`boolean NOT NULL DEFAULT false`)
   - `is_active` (`boolean NOT NULL DEFAULT true`)
   - `created_at` (`timestamptz NOT NULL DEFAULT now()`)
   - `updated_at` (`timestamptz NOT NULL DEFAULT now()`)
   - `deleted_at` (`timestamptz NULL`)
   - Índices únicos parciales:
     - `UQ_inv_warehouses_code_active` sobre `("code")` `WHERE "deleted_at" IS NULL`
     - `UQ_inv_warehouses_single_default` sobre `("is_default")` `WHERE "is_default" = true AND "deleted_at" IS NULL`
   - **Semilla obligatoria de almacenes iniciales:**
     - `ALM-PRINCIPAL` | `Almacén Principal` | `'Almacén central de recepción, almacenamiento y despacho general.'` | `is_default = true`, `allows_dispatch = true`, `allows_treatment_application = false`, `is_active = true`.
     - `ALM-ENFERMERIA` | `Almacén de Enfermería` | `'Almacén operativo de estación de enfermería para aplicación de tratamientos.'` | `is_default = false`, `allows_dispatch = false`, `allows_treatment_application = true`, `is_active = true`.

2. **Nueva tabla `inventory_transfers`:**
   - `id` (`uuid PRIMARY KEY DEFAULT uuid_generate_v4()`)
   - `transfer_number` (`varchar(30) NOT NULL`, `CONSTRAINT "UQ_inv_transfers_number" UNIQUE ("transfer_number")`)
   - `source_warehouse_id` (`uuid NOT NULL`, FK `FK_inv_transfers_source_wh` → `inventory_warehouses(id)` `ON DELETE RESTRICT`, `@Index('IDX_inv_transfers_source_wh')`)
   - `destination_warehouse_id` (`uuid NOT NULL`, FK `FK_inv_transfers_dest_wh` → `inventory_warehouses(id)` `ON DELETE RESTRICT`, `@Index('IDX_inv_transfers_dest_wh')`)
   - `transfer_date` (`timestamptz NOT NULL DEFAULT now()`)
   - `notes` (`text NULL`)
   - `total_units` (`numeric(12,3) NOT NULL DEFAULT '0'`)
   - `total_cost` (`numeric(12,2) NOT NULL DEFAULT '0'`)
   - `performed_by_user_id` (`uuid NOT NULL`, FK `FK_inv_transfers_user` → `users(id)` `ON DELETE RESTRICT`, `@Index('IDX_inv_transfers_user_id')`)
   - `created_at` (`timestamptz NOT NULL DEFAULT now()`)
   - `updated_at` (`timestamptz NOT NULL DEFAULT now()`)
   - Constraints:
     - `CHK_inv_transfers_diff_wh`: `CHECK ("source_warehouse_id" <> "destination_warehouse_id")`
     - `CHK_inv_transfers_total_units`: `CHECK ("total_units" >= 0)`
     - `CHK_inv_transfers_total_cost`: `CHECK ("total_cost" >= 0)`

3. **Nueva tabla `inventory_transfer_items`:**
   - `id` (`uuid PRIMARY KEY DEFAULT uuid_generate_v4()`)
   - `transfer_id` (`uuid NOT NULL`, FK `FK_inv_transfer_items_transfer` → `inventory_transfers(id)` `ON DELETE CASCADE`, `@Index('IDX_inv_transfer_items_transfer_id')`)
   - `variant_id` (`uuid NOT NULL`, FK `FK_inv_transfer_items_variant` → `inventory_product_variants(id)` `ON DELETE RESTRICT`, `@Index('IDX_inv_transfer_items_variant_id')`)
   - `source_batch_id` (`uuid NOT NULL`, FK `FK_inv_transfer_items_src_batch` → `inventory_batches(id)` `ON DELETE RESTRICT`, `@Index('IDX_inv_transfer_items_src_batch')`)
   - `destination_batch_id` (`uuid NOT NULL`, FK `FK_inv_transfer_items_dst_batch` → `inventory_batches(id)` `ON DELETE RESTRICT`, `@Index('IDX_inv_transfer_items_dst_batch')`)
   - `quantity` (`numeric(12,3) NOT NULL`, `CHK_inv_transfer_items_qty`: `CHECK ("quantity" > 0)`)
   - `unit_cost` (`numeric(12,2) NOT NULL DEFAULT '0'`, `CHK_inv_transfer_items_unit_cost`: `CHECK ("unit_cost" >= 0)`)
   - `out_movement_id` (`uuid NULL`, FK `FK_inv_transfer_items_out_mov` → `inventory_movements(id)` `ON DELETE SET NULL`, `@Index('IDX_inv_transfer_items_out_mov')`)
   - `in_movement_id` (`uuid NULL`, FK `FK_inv_transfer_items_in_mov` → `inventory_movements(id)` `ON DELETE SET NULL`, `@Index('IDX_inv_transfer_items_in_mov')`)
   - `notes` (`text NULL`)
   - `created_at` (`timestamptz NOT NULL DEFAULT now()`)

4. **Alteraciones seguras sobre tablas existentes (con backfill a `ALM-PRINCIPAL`):**
   - **`inventory_batches`:**
     - Agregar columna `warehouse_id` (`uuid NULL`) → ejecutar `UPDATE "inventory_batches" SET "warehouse_id" = <id de ALM-PRINCIPAL> WHERE "warehouse_id" IS NULL` → `ALTER COLUMN "warehouse_id" SET NOT NULL`.
     - FK `FK_inv_batches_warehouse` → `inventory_warehouses(id)` `ON DELETE RESTRICT`.
     - Índices: `IDX_inv_batches_warehouse_id ("warehouse_id")` e índice compuesto `IDX_inv_batches_wh_variant_status ("warehouse_id", "variant_id", "status")`.
   - **`inventory_movements`:**
     - Agregar `warehouse_id` (`uuid NULL`) → backfill a `ALM-PRINCIPAL` → `SET NOT NULL` + FK `FK_inv_movements_warehouse` `ON DELETE RESTRICT` + `IDX_inv_movements_warehouse_id`.
     - Agregar `transfer_id` (`uuid NULL`) + FK `FK_inv_movements_transfer` → `inventory_transfers(id)` `ON DELETE SET NULL` + `IDX_inv_movements_transfer_id`.
     - Reemplazar `CHK_inv_movements_type` para incluir `'TRANSFER_OUT'` y `'TRANSFER_IN'` junto a los 11 tipos existentes.
     - **Semántica oficial de saldos en Kardex:** `stock_before` y `stock_after` en `inventory_movements` representan el stock de la variante **dentro del almacén `warehouse_id`** antes y después del movimiento.
   - **`inventory_adjustment_documents`:**
     - Agregar `warehouse_id` (`uuid NULL`) → backfill a `ALM-PRINCIPAL` → `SET NOT NULL` + FK `FK_inv_adj_docs_warehouse` `ON DELETE RESTRICT` + `IDX_inv_adj_docs_warehouse_id`.
   - **`treatment_application_orders`:**
     - Agregar `warehouse_id` (`uuid NULL`) + FK `FK_tao_warehouse` → `inventory_warehouses(id)` `ON DELETE SET NULL` + `IDX_tao_warehouse_id`.

5. **Semilla RBAC en migración:**
   - Nuevos permisos:
     - `manage:inventory-warehouses`: `'Crear, editar y configurar capacidades operativas de almacenes de inventario'`
     - `transfer:inventory`: `'Ejecutar transferencias de stock entre almacenes y consultar comprobantes'`
   - Ambos permisos se asignan al rol `admin`.
   - Nuevos roles (con `ON CONFLICT ("name") DO NOTHING` y asignación idempotente de `role_permissions`):
     - **`Gestor de Inventario`**: `read:inventory`, `create:inventory`, `update:inventory`, `delete:inventory`, `manage:inventory-stock`, `manage:inventory-warehouses`, `transfer:inventory`, `read:reports`.
     - **`Operador de Transferencias`**: `read:inventory`, `transfer:inventory`.
- **Cambios en `down`:** revierte asignaciones `role_permissions`, elimina roles/permisos creados (si no tienen referencias críticas), elimina columnas/FKs/índices de `treatment_application_orders`, `inventory_adjustment_documents`, `inventory_movements`, `inventory_batches`, restaura `CHK_inv_movements_type` original y elimina `inventory_transfer_items`, `inventory_transfers` e `inventory_warehouses` en orden inverso de dependencias.

### 2.2. Entidades TypeORM Nuevas y Actualizadas

- **Nuevas entidades (`src/inventory/entities/`):**
  - `inventory-warehouse.entity.ts` (`InventoryWarehouse`)
  - `inventory-transfer.entity.ts` (`InventoryTransfer`)
  - `inventory-transfer-item.entity.ts` (`InventoryTransferItem`)
- **Entidades actualizadas:**
  - `src/inventory/entities/inventory-batch.entity.ts`: agrega `warehouseId`, relación `@ManyToOne('InventoryWarehouse')` con `FK_inv_batches_warehouse` e índices `IDX_inv_batches_warehouse_id` e `IDX_inv_batches_wh_variant_status`.
  - `src/inventory/entities/inventory-movement.entity.ts`: agrega `InventoryMovementType.TRANSFER_OUT` y `InventoryMovementType.TRANSFER_IN`, `CHK_inv_movements_type` actualizado, `warehouseId` + relación `warehouse`, `transferId` + relación `transfer`.
  - `src/inventory/entities/inventory-adjustment-document.entity.ts`: agrega `warehouseId` + relación `warehouse` (`FK_inv_adj_docs_warehouse`) + `IDX_inv_adj_docs_warehouse_id`.
  - `src/nursing/entities/treatment-application-order.entity.ts`: agrega `warehouseId` (`nullable: true`) + relación `warehouse` (`FK_tao_warehouse`) + `IDX_tao_warehouse_id`.

---

## 3. Descomposición Backend y Reglas de Negocio (`AGENTS.md`)

Todos los archivos nuevos y editados cumplirán estrictamente con `AGENTS.md`: servicios ≤ 200 líneas recomendadas (máximo duro 300), controladores ≤ 150 recomendadas (máximo duro 250), constructores ≤ 5 dependencias, DTOs como `class` con `readonly`, `@Transform` trim y `class-validator`, cero `any`, cero `...dto`, sintaxis de relaciones por objeto, `@Transactional()` + `resolveQueryRunner`, excepciones semánticas tipadas y cero PHI en logs.

### 3.1. DTOs (`src/inventory/dto/`, `src/eventualities/dto/`, `src/nursing/dto/`, `src/reports/dto/`)

- **Nuevos DTOs en `src/inventory/dto/`:**
  - `create-inventory-warehouse.dto.ts`: `code` (trim, uppercase recomendado/normalizado, max 40), `name` (trim, max 120), `description?`, `isDefault?`, `allowsDispatch?`, `allowsTreatmentApplication?`, `isActive?`.
  - `update-inventory-warehouse.dto.ts`: campos opcionales equivalentes con validadores explícitos.
  - `query-inventory-warehouses.dto.ts`: `includeInactive?: boolean`, `capability?: 'DISPATCH' | 'TREATMENT_APPLICATION'`.
  - `create-inventory-transfer.dto.ts`: `sourceWarehouseId` (UUID v4), `destinationWarehouseId` (UUID v4), `notes?`, `items: CreateInventoryTransferItemDto[]` (`@ArrayMinSize(1)`, cada ítem con `variantId`, `sourceBatchId?`, `quantity` > 0, `notes?`).
  - `query-inventory-transfers.dto.ts`: extiende `PaginationQueryDto`, con `sourceWarehouseId?`, `destinationWarehouseId?`, `dateFrom?`, `dateTo?`, `search?`.
- **DTOs existentes actualizados:**
  - `inventory-stock.dto.ts`: `warehouseId?` (UUID v4) en `RegisterBatchEntryDto` y `RegisterStockExitDto`.
  - `create-initial-batch.dto.ts`: `warehouseId?` (UUID v4) en `InitialBatchInputDto`.
  - `create-inventory-adjustment.dto.ts`: `warehouseId?` (UUID v4) en `CreateInventoryAdjustmentDto`.
  - `query-inventory.dto.ts`: `warehouseId?` (UUID v4) en `QueryInventoryDto`; `warehouseId?` (UUID v4) y `capability?: 'DISPATCH' | 'TREATMENT_APPLICATION'` en `QueryAvailableVariantsDto`.
  - `query-inventory-movements.dto.ts`: `warehouseId?` (UUID v4).
  - `query-inventory-adjustments.dto.ts`: `warehouseId?` (UUID v4).
  - `dispatch-eventuality-inventory.dto.ts`: `warehouseId?` (UUID v4).
  - `execute-treatment-order.dto.ts`: `warehouseId?` (UUID v4).
  - `inventory-consolidated-query.dto.ts`: `warehouseId?` (UUID v4).

### 3.2. Helpers Puros (Sin DI / Sin TypeORM) y Transaccionales

1. **`src/inventory/helpers/inventory-warehouse.helper.ts` (+ `.spec.ts`):**
   - `WarehouseCapability` = `'DISPATCH' | 'TREATMENT_APPLICATION'`.
   - `assertWarehouseAllowsCapability(warehouse, capability)`: valida `isActive === true` y la bandera correspondiente (`allowsDispatch` o `allowsTreatmentApplication`); si falla, lanza `InvalidDomainOperationException` con mensaje operativo claro.
   - `assertWarehouseCanBeDeactivated(warehouse, activeStockInWarehouse)`: bloquea desactivar o eliminar si `activeStockInWarehouse > 0` o si `warehouse.isDefault === true`.
   - `resolveEffectiveVariantScope({ requestedWarehouseId, requestedCapability, userHasReadInventory })`:
     - Si `!userHasReadInventory`, fuerza `effectiveCapability = 'TREATMENT_APPLICATION'` (regla de seguridad para médicos APS y enfermería).
     - Determina el conjunto de `allowedWarehouseIds` y si el usuario puede ver un almacén específico o solo los habilitados para tratamiento.

2. **`src/inventory/helpers/inventory-warehouse-stock.helper.ts` (+ `.spec.ts`):**
   - `computeVariantStockInWarehouse(batches, warehouseId)`: suma `availableQuantity` de lotes `ACTIVE` en `warehouseId` aplicando `roundQuantity`.
   - `computeWarehouseStockBreakdown(batches, warehouses)`: genera `WarehouseStockSummary[]` (`warehouseId`, `warehouseCode`, `warehouseName`, `stock`, `allowsDispatch`, `allowsTreatmentApplication`) por variante.
   - `filterAndComputeWarehouseKpis(variants, batches, warehouseId?)`: adapta los KPIs (`totalProducts`, `totalVariants`, `lowStockCount`, `outOfStockCount`, `expiringSoonBatchesCount`, `expiredBatchesCount`) para vista global o filtrada por almacén.

3. **`src/inventory/helpers/inventory-transfer.helper.ts` (+ `.spec.ts`):**
   - `validateTransferRequest(dto)`: valida que `sourceWarehouseId !== destinationWarehouseId`, que no existan ítems con cantidad `<= 0` y normaliza/agrupa o rechaza duplicados conflictivos `(variantId, sourceBatchId)`.
   - `buildTransferBatchClonePayload(sourceBatch, destWarehouseId, transferQty)`: construye el lote destino conservando `batchNumber`, `commercialBrand`, `manufacturer`, `expirationDate`, `unitCost`, `supplierName`, `invoiceReference` y fijando `warehouseId = destWarehouseId`, `initialQuantity = transferQty`, `availableQuantity = transferQty`, `status = ACTIVE`.
   - `summarizeTransferItems(items)`: calcula `totalUnits` y `totalCost` redondeados con `roundQuantity` y `roundMoney`.

4. **`src/inventory/helpers/inventory-warehouse-tx.helper.ts` (Helper Transaccional):**
   - Mantiene `InventoryStockService`, `EventualityInventoryService` y `NursingTreatmentExecutionService` en **≤ 5 dependencias en constructor** al operar exclusivamente sobre `EntityManager`:
     - `resolveWarehouseInTx(em, warehouseId?)`: busca el almacén por `id` o resuelve el único almacén activo con `isDefault = true`; exige `isActive = true`.
     - `resolveCapableWarehouseInTx(em, capability, warehouseId?)`: si `warehouseId` viene informado, lo carga y ejecuta `assertWarehouseAllowsCapability`; si no viene informado, busca los almacenes activos con esa capacidad: si hay exactamente 1, lo auto-selecciona; si hay > 1 o 0, lanza `InvalidDomainOperationException` indicando que debe seleccionar un almacén o habilitar uno.
     - `computeVariantWarehouseStockInTx(em, variantId, warehouseId)`: calcula el stock actual de una variante en `warehouseId` sumando sus lotes `ACTIVE` (bajo la transacción en curso) para poblar `stockBefore` y `stockAfter` exactos por almacén en `inventory_movements`.

### 3.3. Servicios y Controladores

1. **`InventoryWarehousesService` (`src/inventory/services/inventory-warehouses.service.ts`, ≤ 200 líneas):**
   - `findAll(query)`: lista almacenes ordenados por `isDefault DESC, name ASC`, con filtros `includeInactive` y `capability`.
   - `findOne(id)`: obtiene almacén o lanza `EntityNotFoundException`.
   - `create(dto)` (`@Transactional()`): verifica unicidad de `code` activo (`EntityAlreadyExistsException`), si `dto.isDefault === true` desmarca atómicamente el anterior `isDefault`, crea el registro.
   - `update(id, dto)` (`@Transactional()`): valida existencia y unicidad de `code`; si `dto.isActive === false`, valida que el almacén no sea `isDefault` ni tenga lotes con `availableQuantity > 0`; si `dto.isDefault === true`, valida que el almacén quede activo y desmarca el anterior default en la misma transacción.
   - `remove(id)` (`@Transactional()`): valida que no sea `isDefault`, que no tenga stock activo (`availableQuantity > 0`) y ejecuta `softRemove`.

2. **`InventoryWarehousesController` (`src/inventory/controllers/inventory-warehouses.controller.ts`, ≤ 100 líneas):**
   - `@Controller('inventory')`
   - `GET /inventory/warehouses`: `@RequirePermissions('read:inventory', 'transfer:inventory', 'manage:inventory-warehouses', 'read:nursing', 'apply:treatments', 'attend:aps', 'attend:consultations', 'create:eventualities', 'read:reports')`
   - `POST /inventory/warehouses`: `@RequirePermissions('manage:inventory-warehouses')`
   - `PATCH /inventory/warehouses/:id`: `@RequirePermissions('manage:inventory-warehouses')` + `ParseUUIDPipe`
   - `DELETE /inventory/warehouses/:id`: `@RequirePermissions('manage:inventory-warehouses')` + `ParseUUIDPipe`

3. **`InventoryTransfersService` (`src/inventory/services/inventory-transfers.service.ts`, ≤ 220 líneas, ≤ 4 deps):**
   - `executeTransfer(dto, userId)` (`@Transactional()`):
     1. Valida `sourceWarehouseId !== destinationWarehouseId` y existencia/estado activo de ambos almacenes.
     2. Bloquea variantes involucradas en orden determinístico (`lockVariantsInOrder`).
     3. Asigna número secuencial `TRF-YYYY-NNNN` con `allocateSequentialCode(em, 'INV_TRF_' + year, 'TRF-' + year, 4, ...)`.
     4. Por cada ítem:
        - Carga lotes `ACTIVE` del almacén origen (`warehouseId = sourceWarehouseId`, o lote puntual `sourceBatchId` validando que pertenezca a `sourceWarehouseId` y `variantId`).
        - Calcula `sourceStockBefore` (stock de la variante en `sourceWarehouseId`) y asigna vía `allocateFefoBatches(..., { excludeExpired: true })`.
        - Por cada lote asignado:
          - Descuenta `availableQuantity` en origen (pasa a `DEPLETED` si llega a 0) y registra movimiento `TRANSFER_OUT` con `warehouseId = sourceWarehouseId`, `transferId`, `stockBefore`, `stockAfter` (del almacén origen).
          - Busca lote coincidente en destino con `findMatchingBatchInTx(em, variantId, destWarehouseId, sourceBatch.batchNumber)`. Si existe y no está `EXPIRED`, lo recarga (`availableQuantity += qty`, `initialQuantity += qty`, reactiva si estaba `DEPLETED`); si no existe, crea un nuevo `InventoryBatch` clonando lote/vencimiento/marca/costo en `destWarehouseId`.
          - Registra movimiento `TRANSFER_IN` con `warehouseId = destWarehouseId`, `transferId`, `stockBefore`, `stockAfter` (del almacén destino).
          - Crea `InventoryTransferItem` enlazando ambos lotes y ambos movimientos.
     5. Actualiza `totalUnits` y `totalCost` del documento `InventoryTransfer` (manteniendo inalterado `variant.currentStock` consolidado).
     6. Registra log sin PHI (`transferId`, `sourceWarehouseId`, `destinationWarehouseId`, `itemsCount`).

4. **`InventoryTransfersQueryService` (`src/inventory/services/inventory-transfers-query.service.ts`, ≤ 120 líneas):**
   - `findAll(query)`: listado paginado con relaciones `sourceWarehouse`, `destinationWarehouse`, `performedByUser` y `items`.
   - `findOne(id, em?)`: detalle hidratado con ítems, variantes, productos y lotes origen/destino.

5. **`InventoryTransfersController` (`src/inventory/controllers/inventory-transfers.controller.ts`, ≤ 80 líneas):**
   - `@Controller('inventory')`
   - `GET /inventory/transfers`: `@RequirePermissions('read:inventory', 'transfer:inventory')`
   - `GET /inventory/transfers/:id/pdf`: `@RequirePermissions('read:inventory', 'transfer:inventory')` + `ParseUUIDPipe`
   - `GET /inventory/transfers/:id`: `@RequirePermissions('read:inventory', 'transfer:inventory')` + `ParseUUIDPipe`
   - `POST /inventory/transfers`: `@RequirePermissions('transfer:inventory')`

6. **Adaptaciones a Servicios y Controladores Existentes:**
   - **`InventoryStockService`** (conserva ≤ 5 deps y ≤ 290 líneas):
     - `registerBatchEntry(dto, userId, movementType)`: resuelve `warehouse = await resolveWarehouseInTx(em, dto.warehouseId)`, busca lote coincidente por `(variant.id, warehouse.id, batchNumber)`, calcula `warehouseStockBefore` / `warehouseStockAfter` para el movimiento `ENTRY_*` y suma al `variant.currentStock` consolidado.
     - `registerStockExit(dto, userId)`: si `movementType` es `EXIT_EVENTUALITY` o `EXIT_DISPENSATION`, exige almacén con `capability = 'DISPATCH'` mediante `resolveCapableWarehouseInTx`; para otros egresos (`EXIT_ADJUSTMENT`, `EXIT_EXPIRED`) resuelve el almacén explícito o default. Si se pasó `batchId`, verifica que ese lote pertenezca al `warehouseId` resuelto.
     - `deductStockFefoWithinTransaction(em, params)`: exige/resuelve `warehouseId` (si se pasa `batchId` sin `warehouseId`, hereda el `warehouseId` del lote; de lo contrario usa `params.warehouseId` o el almacén por defecto), filtra `loadTargetBatchesForExit(repo, variant.id, warehouseId, params.batchId)`, descuenta lotes, actualiza `variant.currentStock` consolidado y emite movimientos `EXIT_*` con `warehouseId` y `stockBefore`/`stockAfter` calculados sobre el stock de esa variante en `warehouseId`.
     - `updateBatchStatus` & `updateBatchQuantity`: conservan `batch.warehouseId` en los movimientos generados y calculan `stockBefore`/`stockAfter` dentro de `batch.warehouseId`.
   - **`InventoryStockQueryService`** (4-5 deps: `variantRepo`, `batchRepo`, `movementRepo`, `warehouseRepo`, `roleRepo`):
     - `findBatches(variantId?, warehouseId?)`: filtra por `warehouseId` si se envía e incluye relación `warehouse`.
     - `findMovementsPaginated(query)`: agrega filtro `movement.warehouseId = :warehouseId` e incluye `leftJoinAndSelect('movement.warehouse', 'warehouse')` y `transfer`.
     - `findAvailableVariants(query, user)`: consulta los permisos del `user?.roleId` desde `roleRepo`. Si el usuario **no** tiene `read:inventory` (ej. Médico APS o Enfermería), fuerza `effectiveCapability = 'TREATMENT_APPLICATION'`. Filtra los almacenes activos permitidos (y `query.warehouseId` si fue enviado y autorizado), calcula `currentStock` por variante sumando únicamente lotes `ACTIVE` de esos almacenes permitidos y devuelve `warehouseId` / `warehouseStocks` cuando corresponda.
     - `getKpiSummary(warehouseId?)`: calcula KPIs globales o acotados al `warehouseId`.
   - **`InventoryStockController`**:
     - `findBatches`: agrega `@Query('warehouseId', new ParseUUIDPipe({ optional: true })) warehouseId?: string`.
     - `findAvailableVariants`: inyecta `@CurrentUser() user?: JwtPayload` y lo pasa a `stockQueryService.findAvailableVariants(query, user)`.
   - **`InventoryProductsController` & `InventoryProductsService`**:
     - `GET /inventory/kpis`: acepta `@Query('warehouseId', new ParseUUIDPipe({ optional: true })) warehouseId?: string`.
     - `findAllProducts(query)`: carga `variants: { batches: { warehouse: true } }`, adjunta `warehouseStocks` por variante y permite filtrar por `query.warehouseId` (usando `this.dataSource.getRepository(InventoryWarehouse)` sin aumentar las 5 dependencias del constructor).
   - **`InventoryAdjustmentsService` & `InventoryAdjustmentsQueryService`**:
     - `createAndApplyAdjustment(dto, userId)`: resuelve `warehouse = await resolveWarehouseInTx(em, dto.warehouseId)`, guarda `doc.warehouseId = warehouse.id`, calcula `theoreticalStock = await computeVariantWarehouseStockInTx(em, variant.id, warehouse.id)`, aplica líneas positivas (`warehouseId: warehouse.id`) y negativas (`deductStockFefoWithinTransaction` con `warehouseId: warehouse.id`).
     - `findAll` / `findOne`: incluyen relación `warehouse` y filtro por `query.warehouseId`.
   - **`InventoryPdfService` + `src/pdf/templates/`**:
     - Nuevo método `generateTransferPdf(id)` usando plantilla `src/pdf/templates/inventory-transfer.hbs`.
     - Actualizar `generateAdjustmentPdf(id)` y `inventory-adjustment.hbs` para mostrar el nombre del almacén ajustado.
   - **`EventualityInventoryService` & `eventuality-inventory-tx.helper.ts`**:
     - `dispatchFromInventory`: resuelve/valida almacén con `resolveCapableWarehouseInTx(em, 'DISPATCH', dto.warehouseId)` y pasa `warehouseId` a `deductStockFefoWithinTransaction`.
     - `returnToInventory`: restaura al lote original (`origMovement.batchId`) y registra el movimiento `ENTRY_RETURN` con `warehouseId = origMovement.warehouseId` (o lote.warehouseId) y `stockBefore`/`stockAfter` calculados en ese almacén.
   - **`NursingTreatmentExecutionService` & `nursing-execution-items.helper.ts`**:
     - `executeOrder`: resuelve/valida almacén con `resolveCapableWarehouseInTx(em, 'TREATMENT_APPLICATION', dto.warehouseId)`, guarda `order.warehouseId = warehouse.id` y pasa `warehouseId: warehouse.id` a `processAppliedMedicationsInTx` y `processMaterialsInTx` (verificando además que cada medicamento/material tenga stock suficiente en dicho almacén).
   - **`InventoryConsolidatedReportService` + Excel/PDF Helpers**:
     - Acepta `query.warehouseId` opcional: si viene presente, filtra lotes activos, valoración, alertas de vencimiento y Kardex a ese almacén (y añade el nombre del almacén en `filtersSummary`, columna de almacén en tabla de lotes y Kardex).
   - **Orden de registro de controladores en `InventoryModule`:** `InventoryWarehousesController` y `InventoryTransfersController` deben declararse en `controllers: [...]` con rutas estáticas (`/inventory/warehouses`, `/inventory/transfers`) registradas limpiamente sin colisiones con rutas parametrizadas.

---

## 4. Diseño Frontend (`sirca-front-app`)

1. **Tipos (`lib/types.ts`):**
   - `InventoryWarehouse`, `WarehouseCapability`, `WarehouseStockSummary`, `CreateInventoryWarehouseDto`, `UpdateInventoryWarehouseDto`.
   - `InventoryTransfer`, `InventoryTransferItem`, `CreateInventoryTransferDto`, `PaginatedInventoryTransfers`, `QueryInventoryTransfersParams`.
   - Extensión de `InventoryBatch`, `InventoryMovement`, `InventoryAdjustmentDocument`, `AvailableInventoryVariant` (`warehouseStocks?`), `TreatmentApplicationOrder` (`warehouseId?`, `warehouse?`) y payloads correspondientes.
2. **Hooks (`hooks/`):**
   - `hooks/useInventoryWarehouses.ts`: carga catálogo completo o filtrado por capacidad (`DISPATCH` / `TREATMENT_APPLICATION`) y expone CRUD de almacenes.
   - `hooks/useInventoryTransfers.ts`: listado paginado, creación de transferencia atómica y descarga de comprobante PDF (`GET /inventory/transfers/:id/pdf`).
   - `hooks/useInventory.ts`: agrega estado `selectedWarehouseId` (filtro global de almacén) que re-consulta productos, lotes, movimientos, ajustes y KPIs filtrados.
3. **Panel Principal de Inventario (`components/dashboard/inventory/`):**
   - **`InventoryManager.tsx`:**
     - Barra superior selectora de almacén (`Todos los almacenes` | pills por almacén activo con badges de capacidad `Despacho` / `Tratamientos`).
     - Nuevas pestañas:
       - `Transferencias` (visible con `transfer:inventory` o `read:inventory`) → `InventoryTransfersList.tsx` + `InventoryTransferModal.tsx`.
       - `Almacenes` (visible con `manage:inventory-warehouses` o `read:inventory`) → `InventoryWarehousesList.tsx` + `InventoryWarehouseFormModal.tsx`.
   - **`InventoryProductsList.tsx`:** muestra chips de stock por almacén (`Principal: X · Enfermería: Y`) y stock contextual del almacén filtrado.
   - **`InventoryBatchesList.tsx`, `InventoryMovementsList.tsx`, `InventoryAdjustmentsList.tsx`:** muestran badge del almacén y etiquetas visuales para `TRANSFER_OUT` / `TRANSFER_IN`.
   - **`InventoryBatchEntryModal.tsx` & `InitialBatchesEditor.tsx`:** selector de almacén destino (preseleccionado en el almacén por defecto).
   - **`InventoryStockExitModal.tsx`:** selector de almacén origen (restringido a almacenes con `allowsDispatch` cuando el tipo es `EXIT_DISPENSATION` o `EXIT_EVENTUALITY`).
   - **`InventoryAdjustmentModal.tsx`:** selector de almacén a ajustar (calculando stock teórico desde los lotes de ese almacén).
4. **Selector Compartido, Eventualidades, Enfermería, Médicos APS y Reportes:**
   - **`InventoryVariantPicker.tsx`:** agrega props opcionales `warehouseId?: string` y `capability?: 'DISPATCH' | 'TREATMENT_APPLICATION'` y las propaga a `GET /inventory/variants/available`.
   - **`EventualityInventoryDispatchModal.tsx`:** consulta almacenes con `capability=DISPATCH`; si hay exactamente 1 lo auto-selecciona; si hay > 1 muestra selector obligatorio; si hay 0 muestra alerta bloqueante; pasa `warehouseId` a `InventoryVariantPicker` y al payload de despacho.
   - **`NursingOrderExecutionModal.tsx`:** consulta almacenes con `capability=TREATMENT_APPLICATION`; si hay exactamente 1 lo auto-selecciona (mostrando badge informativo); si hay > 1 muestra selector; si hay 0 muestra alerta bloqueante; pasa `warehouseId` a `InventoryVariantPicker` y al payload de ejecución, mostrando el stock real de ese almacén en los medicamentos ordenados.
   - **`ApsPrescriptionTab.tsx` & `CreateTreatmentOrderModal.tsx`:** pasan `capability="TREATMENT_APPLICATION"` tanto a `InventoryVariantPicker` como a la consulta `/inventory/variants/available` (respaldado por el refuerzo obligatorio en backend para roles sin `read:inventory`).
   - **`InventoryConsolidatedReportFilters.tsx` / `InventoryConsolidatedReportModal.tsx`:** agregan selector opcional de almacén (`Todos los almacenes` o uno específico) para exportar PDF y Excel.

---

## 5. Manejo de Errores, Seguridad (Cero-PHI) y Estrategia de Pruebas (TDD)

### 5.1. Matriz de Errores de Dominio Esperados

| Regla Violada | Excepción Backend | Mensaje / Comportamiento |
| :--- | :--- | :--- |
| Código de almacén duplicado en activos | `EntityAlreadyExistsException` | Rechaza creación/actualización manteniendo unicidad `code`. |
| Desactivar o eliminar almacén con stock > 0 o marcado como default | `InvalidDomainOperationException` | Impide pérdida o bloqueo de existencias y garantiza siempre 1 almacén por defecto. |
| Despacho o salida de dispensación desde almacén con `allowsDispatch = false` | `InvalidDomainOperationException` | Indica que el almacén no está habilitado para despachos. |
| Aplicación de tratamiento desde almacén con `allowsTreatmentApplication = false` | `InvalidDomainOperationException` | Indica que el almacén no está habilitado para aplicación de tratamientos. |
| Ningún almacén habilitado para la capacidad requerida | `InvalidDomainOperationException` | Indica configurar al menos un almacén activo con esa capacidad. |
| Transferencia con origen = destino o cantidad ≤ 0 o stock insuficiente en origen | `InvalidDomainOperationException` | Revierte toda la transacción atómicamente (`@Transactional()`). |
| Lote indicado no pertenece a la variante o al almacén seleccionado | `InvalidDomainOperationException` / `EntityNotFoundException` | Impide descontar lotes de otra bodega. |

### 5.2. Privacidad Clínica Cero-PHI en Logs
- Prohibido `console.log` y prohibido registrar diagnósticos, datos clínicos o nombres/cédulas de pacientes en logs de almacenes o transferencias.
- Registrar únicamente identificadores técnicos (`warehouseId`, `transferId`, `variantId`, `batchId`, `orderId`, `eventualityId`).

### 5.3. Estrategia de Pruebas (TDD Red → Green en Vitest)

| Seam / Archivo de Prueba | Casos Verificados |
| :--- | :--- |
| `inventory-warehouse.helper.spec.ts` | Validación de capacidades (`DISPATCH` / `TREATMENT_APPLICATION`), rechazo de almacén inactivo, bloqueo de desactivación con stock > 0 o default, forzado de `TREATMENT_APPLICATION` cuando `!userHasReadInventory`. |
| `inventory-warehouse-stock.helper.spec.ts` | Suma de lotes activos por almacén, desglose `warehouseStocks`, KPIs globales vs. filtrados por almacén. |
| `inventory-transfer.helper.spec.ts` | Validación origen ≠ destino, normalización/agrupación de ítems, construcción de lote clonado en destino preservando vencimiento/costo, totales del documento. |
| `inventory-warehouses.service.spec.ts` | Creación, cambio atómico de `isDefault`, rechazo por código duplicado, rechazo al desactivar almacén con existencias. |
| `inventory-transfers.service.spec.ts` | Transferencia FEFO y por lote específico, creación/recarga en destino, movimientos `TRANSFER_OUT` / `TRANSFER_IN` con saldos por almacén, preservación exacta de `variant.currentStock` consolidado, rollback ante stock insuficiente. |
| `inventory-stock.service.spec.ts` y `inventory-stock-query.service.spec.ts` | Ingreso a almacén default/específico, salida restringida por `allowsDispatch`, FEFO acotado a un almacén, `findAvailableVariants` restringido automáticamente a `allowsTreatmentApplication` para roles sin `read:inventory`. |
| `eventuality-inventory.service.spec.ts` y `nursing-treatment-execution.service.spec.ts` | Rechazo de despacho si `allowsDispatch = false`, rechazo de aplicación si `allowsTreatmentApplication = false`, devolución al lote y almacén original, persistencia de `order.warehouseId`. |
| `inventory-consolidated-report.service.spec.ts` | Filtrado de lotes y movimientos por `warehouseId` sin romper modo consolidado global. |
