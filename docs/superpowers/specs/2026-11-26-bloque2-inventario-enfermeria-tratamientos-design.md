# Especificación Formal de Diseño — Bloque 2: Inventario Avanzado, Panel de Enfermería, Órdenes de Tratamiento y Descuento en Eventualidades

- **Fecha:** 2026-11-26
- **Estado:** Propuesto para Implementación (Spec-Driven)
- **Repositorios afectados:**
  - Backend: `c:\Users\User\Proyectos\sirca\sis-sirca` (`src/inventory/`, `src/nursing/`, `src/eventualities/`, `src/pdf/templates/`, `src/database/migrations/`)
  - Frontend: `c:\Users\User\Proyectos\sirca\sirca-front-app` (`app/dashboard/enfermeria/`, `app/dashboard/inventario/`, `components/dashboard/nursing/`, `components/dashboard/inventory/`, `components/dashboard/medical/aps-workspace/`, `components/dashboard/eventualities/`, `hooks/`, `lib/types.ts`)
- **Documento base de decisiones:** `diseno_maestro_pendientes_sirca.md` (Sección Bloque 2) y `2026-11-23-medical-inventory-design.md`.
- **Precondición operativa:** Bloque 1 estabiliza el WIP de Fase 1 en `src/inventory/` (exclusión de lotes vencidos en FEFO, bloqueo pesimista base, `@Transactional()` en `removeProduct`, corrección de `unitCost`, división de DTOs >150L y `@ApiProperty`).

---

## 1. Objetivos y Alcance (Decisiones Acordadas)

1. **Mejoras Core de Inventario (almacén único, modelo 3 niveles, SIN kits):**
   - Mantener estrictamente **un único almacén** y el modelo de 3 niveles (`InventoryProduct` → `InventoryProductVariant` → `InventoryBatch`), **sin crear kits ni combos** (descartado explícitamente por el usuario).
   - Permitir el **cambio manual de estado de lote** (`ACTIVE` ↔ `QUARANTINE`, y baja manual a `EXPIRED`) manteniendo sincronizado `variant.currentStock` y generando trazabilidad obligatoria en `inventory_movements`.
   - Convertir `GET /inventory/movements` en un endpoint paginado y filtrable en servidor (`PaginationQueryDto`).
   - Optimizar `useInventory` en frontend con recarga selectiva por dominio (`products`, `batches`, `movements`, `categories`, `kpis`, `adjustments`) en lugar de recargar los 6 endpoints tras cada mutación.
2. **Documento de Ajuste de Inventario (`AJU-YYYY-NNNN` + PDF):**
   - Implementar las tablas `inventory_adjustment_documents` e `inventory_adjustment_items` para ajustes positivos y negativos contra conteo físico vs. stock teórico del sistema.
   - Aplicación **atómica y directa** (sin flujo borrador/aprobación) mediante `@Transactional()` + `pessimistic_write` sobre variantes y lotes, generando `ENTRY_ADJUSTMENT` / `EXIT_ADJUSTMENT` en el Kardex y un PDF oficial descargable (`inventory-adjustment.hbs`).
3. **Conexión Inventario ↔ Panel de Médicos + Orden de Aplicación de Tratamiento:**
   - Extender `EventualityTreatmentItem` con `inventoryVariantId` (nullable para preservar texto libre), `applicationMode` (`AMBULATORY_RECIPE` | `NURSING_ORDER`) y `quantityRequested`.
   - Conectar `ApsPrescriptionTab.tsx` con stock en vivo y alertas de vencimiento mediante un selector reutilizable (`InventoryVariantPicker.tsx`).
   - Crear las tablas `treatment_application_orders`, `treatment_application_order_items` y `treatment_application_materials` para emitir órdenes desde consulta médica (APS / Especializada) o desde el detalle de cualquier eventualidad elegible, con su PDF oficial (`treatment-application-order.hbs`).
4. **Panel de Enfermería (`src/nursing/`, RBAC y `/dashboard/enfermeria`):**
   - Crear el módulo `NursingModule`, el rol RBAC `Enfermería` y los permisos `read:nursing`, `apply:treatments` y `create:treatment-orders`.
   - Al ejecutar una orden de tratamiento, la enfermera confirma medicamentos aplicados, **asigna todos los materiales médicos consumidos** (inyectadoras, yelcos, gasas, soluciones, etc.) en la misma transacción `@Transactional()`, descuenta todo por FEFO (`EXIT_NURSING_APPLICATION`), registra signos vitales/notas y **carga el consumo a la eventualidad descontando cobertura** del `ContractCoveragePeriod` cuando corresponda.
5. **Descuento y Devolución Auditable de Inventario en Panel de Eventualidades:**
   - Añadir la acción explícita **"Despachar desde Inventario SIRCA"** en `EventualityDetailsPage.tsx` (`EXIT_EVENTUALITY`), insertando filas en `eventuality_extraction_details` etiquetadas con `sourceType = 'SIRCA_INVENTORY'`, `inventoryVariantId` e `inventoryMovementId`.
   - Soportar **devolución/reverso auditable** parcial o total hacia el inventario (`ENTRY_RETURN`) sin alterar ni mezclar los renglones externos provenientes de OCR o carga manual (`OCR` / `MANUAL`).

---

## 2. Arquitectura General y Flujo de Datos

```mermaid
flowchart LR
    MED["Panel Médico<br/>(ApsPrescriptionTab + Stock en Vivo)"]
    EV["Detalle de Eventualidad<br/>(EventualityDetailsPage)"]
    ORD["Orden de Tratamiento<br/>(ORD-TRT-YYYY-NNNN + PDF)"]
    ENF["Panel de Enfermería<br/>(/dashboard/enfermeria)"]
    INV["Inventario SIRCA<br/>(Variantes, Lotes FEFO, Kardex)"]
    AJU["Documento de Ajuste<br/>(AJU-YYYY-NNNN + PDF)"]
    COB["Cobertura Afiliado<br/>(ContractCoveragePeriod)"]

    MED -- "AMBULATORY_RECIPE" --> REC["PDF Récipe (prescription.hbs)"]
    MED -- "NURSING_ORDER" --> ORD
    EV -- "Emisión Manual" --> ORD
    ORD -- "PENDING -> IN_PROGRESS -> APPLIED" --> ENF
    ENF -- "Meds + Materiales (FEFO)" --> INV
    ENF -- "Consumo SIRCA_INVENTORY + Cobertura" --> EV
    EV -- "Despacho explícito SIRCA / Reverso ENTRY_RETURN" --> INV
    EV -- "Reserva / Débito con Tope" --> COB
    AJU -- "ENTRY_ADJUSTMENT / EXIT_ADJUSTMENT Atómico" --> INV
```

---

## 3. Diseño de Base de Datos y Migraciones PostgreSQL

Todas las tablas, columnas e índices cumplen las convenciones de [`AGENTS.md`](../../../AGENTS.md) y [`GLOSSARY.md`](../../../GLOSSARY.md): `snake_case`, montos financieros en `NUMERIC(12, 2)`, cantidades en `NUMERIC(12, 3)`, fechas de evento en `TIMESTAMPTZ`, índices explícitos en todas las claves foráneas y constraints `CHECK` en BD.

### 3.1. Migración 1: `1793700000000-CreateInventoryAdjustmentTables.ts` (Fase 2A)

#### A. Ampliación de `inventory_movements`
1. Actualizar constraint `CHK_inv_movements_type` en `inventory_movements` para incluir los 3 nuevos tipos auditables:
   - `ENTRY_RETURN` (devolución auditable desde Eventualidad / Enfermería)
   - `QUARANTINE_IN` (traslado de lote `ACTIVE` → `QUARANTINE`, descuenta `current_stock` usable)
   - `QUARANTINE_OUT` (liberación de lote `QUARANTINE` → `ACTIVE`, restaura `current_stock` usable)
2. Agregar índice compuesto `IDX_inv_movements_created_type` en `("created_at" DESC, "movement_type")` para acelerar el Kardex paginado y filtrado en servidor.

#### B. Tabla `inventory_adjustment_documents`
| Columna | Tipo PostgreSQL | Restricciones / Default | Propósito |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT uuid_generate_v4()` | Identificador del documento |
| `document_number` | `varchar(30)` | `NOT NULL`, `UQ_inv_adj_docs_number` | Código secuencial `AJU-YYYY-NNNN` |
| `adjustment_date` | `timestamptz` | `NOT NULL DEFAULT now()` | Fecha/hora efectiva del ajuste |
| `reason_category` | `varchar(40)` | `NOT NULL`, `CHK_inv_adj_reason_cat` | `'PHYSICAL_COUNT' \| 'DAMAGE_LOSS' \| 'EXPIRATION_WRITE_OFF' \| 'DATA_CORRECTION' \| 'OTHER'` |
| `reason_notes` | `text` | `NOT NULL` | Justificación global obligatoria |
| `total_positive_units` | `numeric(12,3)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Suma de unidades ingresadas |
| `total_negative_units` | `numeric(12,3)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Suma de unidades egresadas |
| `net_cost_impact` | `numeric(12,2)` | `NOT NULL DEFAULT 0` | Impacto neto USD (`+` entradas, `-` salidas) |
| `performed_by_user_id` | `uuid` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT`, `IDX_inv_adj_docs_user_id` | Usuario que ejecutó el ajuste |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auditoría |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auditoría |

#### C. Tabla `inventory_adjustment_items`
| Columna | Tipo PostgreSQL | Restricciones / Default | Propósito |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT uuid_generate_v4()` | Identificador del renglón |
| `adjustment_document_id` | `uuid` | `NOT NULL`, `FK -> inventory_adjustment_documents(id) ON DELETE CASCADE`, `IDX_inv_adj_items_doc_id` | Cabecera del ajuste |
| `variant_id` | `uuid` | `NOT NULL`, `FK -> inventory_product_variants(id) ON DELETE RESTRICT`, `IDX_inv_adj_items_variant_id` | Variante ajustada |
| `batch_id` | `uuid` | `NULL`, `FK -> inventory_batches(id) ON DELETE RESTRICT`, `IDX_inv_adj_items_batch_id` | Lote afectado (siempre resuelto tras aplicar) |
| `direction` | `varchar(15)` | `NOT NULL`, `CHK_inv_adj_items_dir` (`'POSITIVE' \| 'NEGATIVE'`) | Dirección del ajuste |
| `theoretical_stock` | `numeric(12,3)` | `NOT NULL`, `CHECK >= 0` | Stock teórico en sistema antes del ajuste |
| `physical_stock` | `numeric(12,3)` | `NOT NULL`, `CHECK >= 0` | Conteo físico declarado |
| `delta_quantity` | `numeric(12,3)` | `NOT NULL`, `CHECK > 0` | Magnitud absoluta del ajuste |
| `unit_cost` | `numeric(12,2)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Costo unitario aplicado |
| `movement_id` | `uuid` | `NULL`, `FK -> inventory_movements(id) ON DELETE SET NULL`, `IDX_inv_adj_items_movement_id` | Movimiento generado en Kardex |
| `notes` | `text` | `NULL` | Observación por línea |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auditoría |

> **Regla de consistencia para salidas FEFO sin lote específico en ajustes negativos:** Cuando un renglón `NEGATIVE` omite `batchId`, el servicio asigna lotes mediante `allocateFefoBatches` (excluyendo vencidos salvo motivo `EXPIRATION_WRITE_OFF` explícito con `batchId`) y persiste **un registro `inventory_adjustment_items` por cada lote asignado**, garantizando relación 1-a-1 exacta entre `batch_id`, `delta_quantity` y `movement_id`, mientras preserva en el encabezado el total teórico y físico de la variante.

---

### 3.2. Migración 2: `1793710000000-AddInventoryLinkToEventualityItemsAndDetails.ts` (Fase 2B)

#### A. Nuevas columnas en `eventuality_treatment_items`
| Columna | Tipo PostgreSQL | Restricciones / Default | Propósito |
| :--- | :--- | :--- | :--- |
| `inventory_variant_id` | `uuid` | `NULL`, `FK -> inventory_product_variants(id) ON DELETE SET NULL`, `IDX_treatment_items_variant_id` | Vínculo opcional con variante SIRCA |
| `application_mode` | `varchar(30)` | `NOT NULL DEFAULT 'AMBULATORY_RECIPE'`, `CHK_treatment_items_app_mode` (`'AMBULATORY_RECIPE' \| 'NURSING_ORDER'`) | Destino del ítem prescrito |
| `quantity_requested` | `numeric(12,3)` | `NULL`, `CHK_treatment_items_qty_req` (`IS NULL OR > 0`) | Unidades solicitadas cuando se despacha o aplica en enfermería |

#### B. Nuevas columnas en `eventuality_extraction_details`
| Columna | Tipo PostgreSQL | Restricciones / Default | Propósito |
| :--- | :--- | :--- | :--- |
| `source_type` | `varchar(30)` | `NOT NULL DEFAULT 'MANUAL'`, `CHK_eed_source_type` (`'OCR' \| 'MANUAL' \| 'SIRCA_INVENTORY'`) | Origen auditable del consumo (`IDX_eed_source_type`) |
| `inventory_variant_id` | `uuid` | `NULL`, `FK -> inventory_product_variants(id) ON DELETE SET NULL`, `IDX_eed_inventory_variant_id` | Variante descontada de SIRCA |
| `inventory_movement_id` | `uuid` | `NULL`, `FK -> inventory_movements(id) ON DELETE SET NULL`, `IDX_eed_inventory_movement_id` | Movimiento Kardex de salida origen |
| `returned_quantity` | `numeric(10,3)` | `NOT NULL DEFAULT 0`, `CHK_eed_returned_qty` (`>= 0 AND <= "quantity"`) | Cantidad ya devuelta al inventario |
| `return_movement_id` | `uuid` | `NULL`, `FK -> inventory_movements(id) ON DELETE SET NULL`, `IDX_eed_return_movement_id` | Último movimiento Kardex de devolución (`ENTRY_RETURN`) |
| `returned_at` | `timestamptz` | `NULL` | Fecha/hora de la devolución |
| `returned_by_user_id` | `uuid` | `NULL`, `FK -> users(id) ON DELETE SET NULL`, `IDX_eed_returned_by_user_id` | Usuario que ejecutó la devolución |
| `return_reason` | `text` | `NULL` | Motivo auditable de la devolución |

- Backfill en la migración: filas existentes con `raw_line_text IS NOT NULL` pasan a `source_type = 'OCR'`; el resto queda en `'MANUAL'`.

---

### 3.3. Migración 3: `1793720000000-CreateTreatmentApplicationOrdersAndNursingRole.ts` (Fase 2C)

#### A. Tabla `treatment_application_orders`
| Columna | Tipo PostgreSQL | Restricciones / Default | Propósito |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT uuid_generate_v4()` | Identificador de la orden |
| `order_number` | `varchar(30)` | `NOT NULL`, `UQ_tao_order_number` | Código secuencial `ORD-TRT-YYYY-NNNN` |
| `eventuality_id` | `uuid` | `NOT NULL`, `FK -> eventualities(id) ON DELETE CASCADE`, `IDX_tao_eventuality_id` | Eventualidad origen |
| `person_id` | `uuid` | `NOT NULL`, `FK -> persons(id) ON DELETE RESTRICT`, `IDX_tao_person_id` | Paciente |
| `contract_person_id` | `uuid` | `NOT NULL`, `FK -> contract_persons(id) ON DELETE RESTRICT`, `IDX_tao_contract_person_id` | Afiliación activa |
| `ordered_by_doctor_id` | `uuid` | `NULL`, `FK -> doctors(id) ON DELETE SET NULL`, `IDX_tao_doctor_id` | Médico prescriptor (si aplica) |
| `ordered_by_user_id` | `uuid` | `NOT NULL`, `FK -> users(id) ON DELETE RESTRICT`, `IDX_tao_ordered_user_id` | Usuario emisor |
| `applied_by_user_id` | `uuid` | `NULL`, `FK -> users(id) ON DELETE SET NULL`, `IDX_tao_applied_user_id` | Enfermera(o) ejecutor(a) |
| `status` | `varchar(20)` | `NOT NULL DEFAULT 'PENDING'`, `CHK_tao_status` (`'PENDING' \| 'IN_PROGRESS' \| 'APPLIED' \| 'CANCELLED'`), `IDX_tao_status` | Ciclo de vida de la orden |
| `clinical_indications` | `text` | `NULL` | Indicaciones clínicas del médico |
| `nursing_notes` | `text` | `NULL` | Notas de evolución / aplicación en enfermería |
| `vital_signs` | `jsonb` | `NULL` | `{ ta?, fc?, fr?, temp?, satO2?, notes? }` |
| `total_inventory_cost` | `numeric(12,2)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Costo total inventario (meds + materiales) |
| `total_coverage_charged` | `numeric(12,2)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Monto cargado a cobertura del afiliado |
| `started_at` | `timestamptz` | `NULL` | Inicio de atención en enfermería |
| `applied_at` | `timestamptz` | `NULL` | Cierre de aplicación |
| `cancelled_at` | `timestamptz` | `NULL` | Fecha de cancelación |
| `cancellation_reason` | `text` | `NULL` | Motivo de cancelación |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auditoría |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auditoría |

#### B. Tabla `treatment_application_order_items`
| Columna | Tipo PostgreSQL | Restricciones / Default | Propósito |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT uuid_generate_v4()` | Identificador del ítem |
| `order_id` | `uuid` | `NOT NULL`, `FK -> treatment_application_orders(id) ON DELETE CASCADE`, `IDX_taoi_order_id` | Orden padre |
| `treatment_item_id` | `uuid` | `NULL`, `FK -> eventuality_treatment_items(id) ON DELETE SET NULL`, `IDX_taoi_treatment_item_id` | Renglón de récipe origen |
| `inventory_variant_id` | `uuid` | `NULL`, `FK -> inventory_product_variants(id) ON DELETE SET NULL`, `IDX_taoi_variant_id` | Variante vinculada (null si paciente trae su propio medicamento) |
| `medication_name` | `varchar(255)` | `NOT NULL` | Nombre del medicamento |
| `dosage` | `varchar(150)` | `NOT NULL` | Dosis indicada |
| `administration_route` | `varchar(100)` | `NULL` | Vía de administración |
| `quantity_ordered` | `numeric(12,3)` | `NOT NULL`, `CHECK > 0` | Cantidad ordenada |
| `quantity_applied` | `numeric(12,3)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Cantidad efectivamente aplicada |
| `instructions` | `text` | `NULL` | Instrucciones específicas |
| `is_applied` | `boolean` | `NOT NULL DEFAULT false` | Si se aplicó o se omitió en enfermería |
| `unit_cost` | `numeric(12,2)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Costo promedio ponderado FEFO |
| `total_cost` | `numeric(12,2)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Costo total del ítem |
| `inventory_movement_id` | `uuid` | `NULL`, `FK -> inventory_movements(id) ON DELETE SET NULL`, `IDX_taoi_movement_id` | Movimiento principal en Kardex |
| `extraction_detail_id` | `uuid` | `NULL`, `FK -> eventuality_extraction_details(id) ON DELETE SET NULL`, `IDX_taoi_eed_id` | Renglón generado en consumo de eventualidad |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auditoría |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auditoría |

#### C. Tabla `treatment_application_materials`
| Columna | Tipo PostgreSQL | Restricciones / Default | Propósito |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PK DEFAULT uuid_generate_v4()` | Identificador del material utilizado |
| `order_id` | `uuid` | `NOT NULL`, `FK -> treatment_application_orders(id) ON DELETE CASCADE`, `IDX_tam_order_id` | Orden padre |
| `inventory_variant_id` | `uuid` | `NOT NULL`, `FK -> inventory_product_variants(id) ON DELETE RESTRICT`, `IDX_tam_variant_id` | Material médico del inventario SIRCA |
| `material_name` | `varchar(255)` | `NOT NULL` | Descripción snapshot de la variante |
| `quantity_used` | `numeric(12,3)` | `NOT NULL`, `CHECK > 0` | Cantidad consumida |
| `unit_cost` | `numeric(12,2)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Costo promedio ponderado FEFO |
| `total_cost` | `numeric(12,2)` | `NOT NULL DEFAULT 0`, `CHECK >= 0` | Costo total del material |
| `inventory_movement_id` | `uuid` | `NULL`, `FK -> inventory_movements(id) ON DELETE SET NULL`, `IDX_tam_movement_id` | Movimiento Kardex `EXIT_NURSING_APPLICATION` |
| `extraction_detail_id` | `uuid` | `NULL`, `FK -> eventuality_extraction_details(id) ON DELETE SET NULL`, `IDX_tam_eed_id` | Renglón generado en consumo de eventualidad |
| `notes` | `text` | `NULL` | Nota opcional |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Auditoría |

#### D. Semilla RBAC (Rol `Enfermería` y Permisos)
- **Nuevos permisos:**
  1. `read:nursing`: `'Consultar cola de órdenes de aplicación de tratamiento y panel de enfermería'`
  2. `apply:treatments`: `'Iniciar y ejecutar órdenes de aplicación de tratamiento, descontar inventario y cargar materiales'`
  3. `create:treatment-orders`: `'Emitir órdenes de aplicación de tratamiento desde consultas médicas y eventualidades'`
- **Nuevo rol:**
  - `Enfermería`: `'Personal de enfermería encargado de aplicar órdenes de tratamiento y registrar materiales médicos utilizados'`
- **Asignaciones en `role_permissions` (`ON CONFLICT DO NOTHING`):**
  - `admin` ← `read:nursing`, `apply:treatments`, `create:treatment-orders`
  - `Enfermería` ← `read:nursing`, `apply:treatments`, `read:inventory`, `read:eventualities`
  - `Medico` ← `create:treatment-orders`, `read:nursing`
  - `Medico Consultas` ← `create:treatment-orders`, `read:nursing`
  - `Medico Auditor` ← `read:nursing`

---

## 4. Descomposición de Módulos, Servicios y Controladores NestJS

Todos los archivos nuevos o editados cumplen estrictamente los límites de `AGENTS.md`: servicios `<= 200-300L`, controladores `<= 150-250L`, `<= 5` dependencias por constructor, DTOs como `class` `<= 150L` con `@ApiProperty` y `@Transform`, parámetros UUID con `ParseUUIDPipe`, `@Transactional()`, cero `any`, cero `...dto`, cero `@Inject(REQUEST)`, y **cero PHI/diagnósticos CIE-10 en logs** (registrar solo `eventualityId`, `orderId`, `documentId`, `variantId`, `requestId`).

### 4.1. Módulo `src/inventory/` (Extensiones Fase 2A)

| Archivo | Responsabilidad | Límite / Restricción |
| :--- | :--- | :--- |
| `src/inventory/entities/inventory-adjustment-document.entity.ts` | Entidad cabecera `AJU-YYYY-NNNN` | `<= 120L` |
| `src/inventory/entities/inventory-adjustment-item.entity.ts` | Entidad detalle de ajuste | `<= 120L` |
| `src/inventory/dto/query-inventory-movements.dto.ts` | Extiende `PaginationQueryDto` (`variantId`, `productId`, `batchId`, `movementType`, `eventualityId`, `dateFrom`, `dateTo`, `search`) | `<= 90L` |
| `src/inventory/dto/update-batch-status.dto.ts` | `status` (`ACTIVE \| QUARANTINE \| EXPIRED`) + `reason` obligatorio | `<= 45L` |
| `src/inventory/dto/create-inventory-adjustment.dto.ts` | `reasonCategory`, `reasonNotes`, `items[]` (`variantId`, `batchId?`, `direction`, `physicalStock`, `notes?`, `newBatchNumber?`, `expirationDate?`, `commercialBrand?`, `unitCost?`) | `<= 140L` |
| `src/inventory/helpers/inventory-adjustment.helper.ts` | Funciones puras 100% libres de DI: cálculo de delta desde `theoreticalStock` vs `physicalStock`, validación de no-negatividad y agregados del documento (`totalPositiveUnits`, `totalNegativeUnits`, `netCostImpact`) | `<= 140L` + `.spec.ts` |
| `src/inventory/services/inventory-stock.service.ts` | Mantiene solo operaciones de escritura (`registerBatchEntry`, `registerStockExit`, `updateBatchStatus`, `deductStockFefoWithinTransaction`) con `@Transactional()` y `pessimistic_write` (tras extraer lecturas a `InventoryStockQueryService`) | `<= 240L`, 4 deps |
| `src/inventory/services/inventory-stock-query.service.ts` | Sub-servicio dedicado a lecturas (`findBatches`, `findMovementsPaginated`, `findAvailableVariants`, `getKpiSummary`), evitando que `InventoryStockService` supere 300L entre Bloques 1–3 | `<= 180L`, 3 deps |
| `src/inventory/services/inventory-adjustments.service.ts` | `createAndApplyAdjustment(dto, userId)`, `findAll(query)`, `findOne(id)` con `@Transactional()`, `pessimistic_write` ordenado por `variantId` y generación de código `AJU-YYYY-NNNN` vía `allocateSequentialCode` | `<= 240L`, 4 deps |
| `src/inventory/services/inventory-pdf.service.ts` | Genera PDF oficial `inventory-adjustment.hbs` vía `PdfService` | `<= 120L`, 3 deps |
| `src/inventory/controllers/inventory-adjustments.controller.ts` | `@Controller('inventory')`: `GET adjustments`, `GET adjustments/:id`, `POST adjustments`, `GET adjustments/:id/pdf` | `<= 100L` |
| `src/inventory/controllers/inventory-stock.controller.ts` | Añade `PATCH batches/:id/status`, `GET variants/available`, y actualiza `GET movements` a `QueryInventoryMovementsDto` (inyecta `InventoryStockService` + `InventoryStockQueryService`) | `<= 110L` |

#### Reglas de Negocio Críticas en `InventoryStockService` y `InventoryAdjustmentsService`
1. **Cambio manual de estado de lote (`PATCH /inventory/batches/:id/status`):**
   - Bloquea primero la `InventoryProductVariant` y luego el `InventoryBatch` con `lock: { mode: 'pessimistic_write' }`.
   - Prohíbe transicionar desde `DEPLETED` o desde `EXPIRED` hacia `ACTIVE` (para reingresar stock se exige un Documento de Ajuste positivo).
   - `ACTIVE` → `QUARANTINE`: mantiene `batch.availableQuantity` intacto, cambia `batch.status = QUARANTINE`, descuenta `batch.availableQuantity` de `variant.currentStock` y registra movimiento `QUARANTINE_IN` (si `availableQuantity > 0`).
   - `QUARANTINE` → `ACTIVE`: valida que el lote no esté vencido (`classifyExpirationStatus(batch.expirationDate) !== 'EXPIRED'`), cambia `batch.status = ACTIVE`, suma `batch.availableQuantity` a `variant.currentStock` y registra movimiento `QUARANTINE_OUT` (si `availableQuantity > 0`).
   - `ACTIVE` → `EXPIRED`: pone `batch.status = EXPIRED`, si `availableQuantity > 0` registra `EXIT_EXPIRED` por ese monto, reduce `variant.currentStock` y lleva `batch.availableQuantity = 0`.
   - `QUARANTINE` → `EXPIRED`: pone `batch.status = EXPIRED`, registra `EXIT_EXPIRED` de auditoría (si `availableQuantity > 0`) con `stockBefore = stockAfter = variant.currentStock` (ya estaba descontado del stock usable) y lleva `batch.availableQuantity = 0`.
2. **Descuento interno reusable para otros módulos (`deductStockFefoWithinTransaction`):**
   - `InventoryStockService` expone un método `@Transactional()` reutilizable por `NursingTreatmentExecutionService` y `EventualityInventoryService` que opera dentro de la transacción ALS activa (`resolveQueryRunner`), adquiere `pessimistic_write` sobre `InventoryProductVariant` y sus `InventoryBatch` elegibles, ejecuta `allocateFefoBatches` (excluyendo lotes vencidos), actualiza lotes/stock, crea los `InventoryMovement` y retorna `{ movements, weightedUnitCost, totalCost }`. Así se evita duplicar la lógica FEFO entre módulos.

---

### 4.2. Módulo `src/eventualities/` (Extensiones Fase 2B)

> **Regla `AGENTS.md`:** `eventualities.service.ts` tiene 2,529 líneas (God Class heredada) y **no debe ser tocada**. En Bloque 1 la lógica de consumos y consulta clínica se extrajo hacia `EventualityFinalizationService` y `EventualityClinicalAttentionService`. Toda nueva lógica de inventario en eventualidades va a `EventualityInventoryService` + `EventualityInventoryController` + `eventuality-inventory.helper.ts`, realizando únicamente ajustes quirúrgicos mínimos en `EventualityFinalizationService.updateExtractionDetails` (preservar filas `SIRCA_INVENTORY`) y `EventualityClinicalAttentionService.saveApsConsultation` (persistir `inventoryVariantId`, `applicationMode`, `quantityRequested` y sincronizar orden de enfermería).

| Archivo | Responsabilidad | Límite / Restricción |
| :--- | :--- | :--- |
| `src/eventualities/entities/eventuality-treatment-item.entity.ts` | Añade `inventoryVariantId`, `applicationMode`, `quantityRequested` | `<= 90L` |
| `src/eventualities/entities/eventuality-extraction-detail.entity.ts` | Añade `ExtractionSourceType` (`OCR \| MANUAL \| SIRCA_INVENTORY`), `sourceType`, `inventoryVariantId`, `inventoryMovementId`, `returnedQuantity`, `returnMovementId`, `returnedAt`, `returnedByUserId`, `returnReason` | `<= 195L` |
| `src/eventualities/dto/dispatch-eventuality-inventory.dto.ts` | `DispatchEventualityInventoryDto` (`items: Array<{ variantId, quantity, batchId?, notes? }>`) + `ReturnEventualityInventoryDto` (`quantity`, `reason`) | `<= 95L` |
| `src/eventualities/helpers/eventuality-inventory.helper.ts` | Funciones puras: cálculo de precio unitario efectivo (`variant.salePrice ?? roundMoney(unitCost * appliedFactor)` respetando `product.isCoveredByPolicy`), cálculo proporcional de devolución (`returnedCost`, `returnedCoverage`), validación de estados editables | `<= 140L` + `.spec.ts` |
| `src/eventualities/services/eventuality-inventory.service.ts` | `dispatchFromInventory(eventualityId, dto, userId)` y `returnToInventory(eventualityId, detailId, dto, userId)` con `@Transactional()`, `pessimistic_write` y actualización con tope de `ContractCoveragePeriod` | `<= 230L`, 4 deps (`dataSource`, `inventoryStockService`, `coveragePeriodService`, `systemSettingsService`) |
| `src/eventualities/controllers/eventuality-inventory.controller.ts` | `@Controller('eventualities')`: `POST :id/inventory-dispatch` (`manage:eventualities`, `update:eventualities`, `manage:inventory-stock`) y `POST :id/inventory-dispatch/:detailId/return` (`manage:eventualities`, `update:eventualities`, `manage:inventory-stock`) | `<= 70L` |

#### Reglas de Negocio en Despacho y Devolución de Eventualidades
1. **Estados permitidos para despacho/devolución:** `CLINIC_PROCESS`, `DOCTOR_QUEUE`, `SCHEDULED`, `WAITING_INVOICE`, `UNDER_ADMIN_REVIEW`. Bloqueado en `PENDING_APPROVAL`, `CLOSED`, `CANCELLED`, `REJECTED` mediante `InvalidDomainOperationException`.
2. **Protección de filas `SIRCA_INVENTORY` en `EventualityFinalizationService.updateExtractionDetails`:**
   - Al ejecutar `PUT /eventualities/:id/extraction-details`, las filas existentes en BD con `sourceType === 'SIRCA_INVENTORY'` **no se eliminan ni se reescriben** desde `dto.items`; cualquier ítem en `dto.items` cuyo `id` corresponda a una fila `SIRCA_INVENTORY` es ignorado para mutación de cantidad/costo (se conservan intactos los registros en BD) y sus totales se suman al cómputo global de `totalCost` y `reservedCoverageAmount` de la eventualidad. De este modo editar o borrar un ítem OCR/MANUAL jamás altera el stock de SIRCA.
3. **Devolución auditable (`returnToInventory`):**
   - Verifica `detail.sourceType === 'SIRCA_INVENTORY'` y `requestedQty <= roundQuantity(detail.quantity - detail.returnedQuantity)`.
   - Localiza el movimiento original `detail.inventoryMovementId` y su `batchId`: restaura `availableQuantity += requestedQty` en ese lote (si `status === DEPLETED`, cambia a `ACTIVE`), incrementa `variant.currentStock += requestedQty` e inserta `InventoryMovement` con `movementType = ENTRY_RETURN`, `eventualityId`, `performedByUserId`, `reasonOrNotes`.
   - Recalcula `detail.returnedQuantity`, registra `returnMovementId`, `returnedAt = new Date()`, `returnedByUserId`, `returnReason`. Si `returnedQuantity === detail.quantity`, marca `detail.status = ExtractionStatus.REMOVED`; si es parcial, actualiza `totalCost` y `calculatedSalePrice` sobre la cantidad neta activa (`quantity - returnedQuantity`).
   - Libera proporcionalmente la reserva en `ContractCoveragePeriod` usando `coveragePeriodService.updateLockedCoverageWithCap(periodId, oldLocked, Math.max(0, oldLocked - coverageToRelease), em)` y actualiza `eventuality.totalCost`, `reservedCoverageAmount` y `totalCoverageDeducted`.

---

### 4.3. Nuevo Módulo `src/nursing/` (Fase 2C)

Para evitar cualquier dependencia circular, **`NursingModule` NO importa `EventualitiesModule`**: importa `InventoryModule`, `ContractsModule`, `PdfModule` y `SystemSettingsModule`, y registra sus repositorios propios junto con los de `Eventuality`, `EventualityExtractionDetail`, `EventualityMovement`, `EventualityTreatmentItem`, `Doctor`, `User`, `Person`, `ContractPerson`. A su vez, `EventualitiesModule` importa `NursingModule` para que `EventualityClinicalAttentionService.saveApsConsultation` invoque `NursingOrdersCommandService.syncOrderFromConsultation(...)`.

| Archivo | Responsabilidad | Límite / Restricción |
| :--- | :--- | :--- |
| `src/nursing/nursing.module.ts` | Registra entidades, controladores, servicios y exporta `NursingOrdersCommandService` | `<= 80L` |
| `src/nursing/entities/treatment-application-order.entity.ts` | Entidad `treatment_application_orders` | `<= 160L` |
| `src/nursing/entities/treatment-application-order-item.entity.ts` | Entidad `treatment_application_order_items` | `<= 140L` |
| `src/nursing/entities/treatment-application-material.entity.ts` | Entidad `treatment_application_materials` | `<= 120L` |
| `src/nursing/dto/query-nursing-orders.dto.ts` | Extiende `PaginationQueryDto` (`status?`, `eventualityId?`, `search?`, `dateFrom?`, `dateTo?`) | `<= 70L` |
| `src/nursing/dto/create-treatment-order.dto.ts` | Emisión manual de orden desde eventualidad o consulta (`eventualityId`, `clinicalIndications?`, `items[]`) | `<= 110L` |
| `src/nursing/dto/execute-treatment-order.dto.ts` | `appliedItems: Array<{ orderItemId, isApplied, quantityApplied }>`, `materials: Array<{ variantId, quantityUsed, notes? }>`, `vitalSigns?`, `nursingNotes?` | `<= 120L` |
| `src/nursing/dto/cancel-treatment-order.dto.ts` | `reason` obligatorio | `<= 35L` |
| `src/nursing/helpers/nursing-treatment.helper.ts` | Funciones puras: transiciones válidas (`PENDING -> IN_PROGRESS \| CANCELLED`, `IN_PROGRESS -> APPLIED \| CANCELLED`), validación de cantidades aplicadas, agregación de costos e importes de cobertura (`isCoveredByPolicy`), armado de payloads de consumo | `<= 160L` + `.spec.ts` |
| `src/nursing/services/nursing-orders-query.service.ts` | `findAll(query)`, `findOne(id)`, `findByEventuality(eventualityId)`, `getQueueSummary()` | `<= 170L`, 2 deps |
| `src/nursing/services/nursing-orders-command.service.ts` | `createManualOrder(dto, userId)`, `syncOrderFromConsultation(em, eventuality, treatmentItems, clinicalIndications, doctorId, userId)`, `startOrder(id, userId)`, `cancelOrder(id, dto, userId)` | `<= 230L`, 4 deps |
| `src/nursing/services/nursing-treatment-execution.service.ts` | `executeOrder(id, dto, userId)` con `@Transactional()`, `pessimistic_write` sobre orden/eventualidad/inventario/cobertura, FEFO `EXIT_NURSING_APPLICATION` para medicamentos y materiales, inserción en `eventuality_extraction_details` (`SIRCA_INVENTORY`) y cargo a `ContractCoveragePeriod` | `<= 250L`, 4 deps (`dataSource`, `inventoryStockService`, `coveragePeriodService`, `systemSettingsService`) |
| `src/nursing/services/nursing-pdf.service.ts` | Genera PDF de la orden (`treatment-application-order.hbs`) | `<= 140L`, 3 deps |
| `src/nursing/controllers/nursing-orders.controller.ts` | `@Controller('nursing')`: `GET orders`, `GET orders/summary`, `GET orders/:id`, `POST orders`, `PATCH orders/:id/start`, `POST orders/:id/execute`, `PATCH orders/:id/cancel`, `GET orders/:id/pdf` | `<= 150L` |

#### Reglas de Cobertura al Ejecutar Tratamiento en Enfermería (`NursingTreatmentExecutionService.executeOrder`)
1. Bloquea `TreatmentApplicationOrder` con `pessimistic_write` y verifica `status IN ('PENDING', 'IN_PROGRESS')`. Bloquea la `Eventuality` asociada y verifica `status NOT IN ('CANCELLED', 'REJECTED')`.
2. Para cada medicamento con `isApplied === true && quantityApplied > 0`:
   - Si `inventoryVariantId !== null`: llama a `inventoryStockService.deductStockFefoWithinTransaction(..., InventoryMovementType.EXIT_NURSING_APPLICATION, eventualityId, ...)` y crea `EventualityExtractionDetail` (`category = MEDICAMENTO`, `sourceType = 'SIRCA_INVENTORY'`, `inventoryVariantId`, `inventoryMovementId`).
   - Si `inventoryVariantId === null`: marca aplicado sin tocar inventario ni generar costo SIRCA (medicamento externo traído por el paciente).
3. Para cada material en `dto.materials` (`quantityUsed > 0`):
   - Valida que la variante exista y sea `MATERIAL_MEDICO` (o insumo activo), descuenta FEFO con `EXIT_NURSING_APPLICATION`, inserta `TreatmentApplicationMaterial` y crea `EventualityExtractionDetail` (`category = MATERIAL`, `sourceType = 'SIRCA_INVENTORY'`, `inventoryVariantId`, `inventoryMovementId`).
4. **Cálculo y cargo a cobertura:**
   - Para cada ítem SIRCA creado, el costo de inventario es `totalCost` y el monto cubierto solicitado es `0` si `product.isCoveredByPolicy === false`, o `roundMoney(resolvedUnitPrice * qty)` donde `resolvedUnitPrice = variant.salePrice ?? roundMoney(weightedUnitCost * Number(eventuality.appliedFactor))`.
   - **Si la eventualidad está abierta** (`status !== CLOSED`): llama a `coveragePeriodService.updateLockedCoverageWithCap(eventuality.coveragePeriodId, oldLocked, oldLocked + totalCoverageRequested, em)` y actualiza `eventuality.totalCost += totalInventoryCost`, `eventuality.reservedCoverageAmount = actualLockedAmount`, `eventuality.totalCoverageDeducted = actualLockedAmount`.
   - **Si la eventualidad ya estaba `CLOSED`** (caso excepcional de cierre administrativo previo): utiliza `updateLockedCoverageWithCap(periodId, 0, totalCoverageRequested, em)` seguido de `releaseAndDeductCoverage(periodId, actualLockedAmount, actualLockedAmount, em)` para consolidar en `consumedCoverage` y registra los `EventualityMovement` (`MEDICAMENTO` / `MATERIAL`) con `totalCoverageDeducted` actualizado.
5. Marca `order.status = APPLIED`, `appliedByUserId = userId`, `appliedAt = now`, `totalInventoryCost`, `totalCoverageCharged` (= incremento real de cobertura cargado).

---

## 5. Diseño de APIs REST y Contratos DTO

Todos los endpoints usan `JwtAuthGuard` + `PermissionsGuard` (`@RequirePermissions(...)`), `ParseUUIDPipe` en parámetros UUID y `PaginationQueryDto` en listados paginados.

### 5.1. Inventario (`InventoryStockController` + `InventoryAdjustmentsController`)
| Método y Ruta | Permisos | Request / Query | Response |
| :--- | :--- | :--- | :--- |
| `PATCH /inventory/batches/:id/status` | `manage:inventory-stock`, `update:inventory` | `UpdateBatchStatusDto` | `InventoryBatch` actualizado |
| `GET /inventory/movements` | `read:inventory`, `read:plans` | `QueryInventoryMovementsDto` | `{ data, total, page, limit, totalPages }` |
| `GET /inventory/variants/available` | `read:inventory`, `attend:aps`, `attend:consultations`, `create:eventualities`, `read:nursing`, `apply:treatments` | `?search=&productType=&includeOutOfStock=` | `AvailableInventoryVariantDto[]` |
| `GET /inventory/adjustments` | `read:inventory`, `manage:inventory-stock` | `PaginationQueryDto` + `?search=&reasonCategory=` | `{ data, total, page, limit, totalPages }` |
| `GET /inventory/adjustments/:id` | `read:inventory`, `manage:inventory-stock` | `ParseUUIDPipe` | `InventoryAdjustmentDocument` con `items` |
| `POST /inventory/adjustments` | `manage:inventory-stock` | `CreateInventoryAdjustmentDto` | `InventoryAdjustmentDocument` aplicado |
| `GET /inventory/adjustments/:id/pdf` | `read:inventory`, `manage:inventory-stock` | `ParseUUIDPipe` | `application/pdf` (`ajuste-inventario-AJU-YYYY-NNNN.pdf`) |

### 5.2. Eventualidades (`EventualityInventoryController`)
| Método y Ruta | Permisos | Request | Response |
| :--- | :--- | :--- | :--- |
| `POST /eventualities/:id/inventory-dispatch` | `manage:eventualities`, `update:eventualities`, `manage:inventory-stock` | `DispatchEventualityInventoryDto` | `{ eventuality, dispatchedDetails, coverageAdded, patientExcessAdded }` |
| `POST /eventualities/:id/inventory-dispatch/:detailId/return` | `manage:eventualities`, `update:eventualities`, `manage:inventory-stock` | `ReturnEventualityInventoryDto` | `{ eventuality, updatedDetail, returnMovementId }` |

### 5.3. Enfermería y Órdenes de Tratamiento (`NursingOrdersController`)
| Método y Ruta | Permisos | Request / Query | Response |
| :--- | :--- | :--- | :--- |
| `GET /nursing/orders` | `read:nursing`, `apply:treatments` | `QueryNursingOrdersDto` | `{ data, total, page, limit, totalPages }` |
| `GET /nursing/orders/summary` | `read:nursing`, `apply:treatments` | — | `{ pendingCount, inProgressCount, appliedTodayCount, cancelledCount }` |
| `GET /nursing/orders/:id` | `read:nursing`, `apply:treatments`, `attend:aps`, `attend:consultations`, `read:eventualities` | `ParseUUIDPipe` | `TreatmentApplicationOrder` hidratada |
| `POST /nursing/orders` | `create:treatment-orders`, `attend:aps`, `attend:consultations`, `manage:eventualities` | `CreateTreatmentOrderDto` | `TreatmentApplicationOrder` (`PENDING`) |
| `PATCH /nursing/orders/:id/start` | `apply:treatments` | `ParseUUIDPipe` | `TreatmentApplicationOrder` (`IN_PROGRESS`) |
| `POST /nursing/orders/:id/execute` | `apply:treatments` | `ExecuteTreatmentOrderDto` | `TreatmentApplicationOrder` (`APPLIED`) |
| `PATCH /nursing/orders/:id/cancel` | `apply:treatments`, `create:treatment-orders`, `manage:eventualities` | `CancelTreatmentOrderDto` | `TreatmentApplicationOrder` (`CANCELLED`) |
| `GET /nursing/orders/:id/pdf` | `read:nursing`, `apply:treatments`, `attend:aps`, `attend:consultations`, `read:eventualities` | `ParseUUIDPipe` | `application/pdf` (`orden-tratamiento-ORD-TRT-YYYY-NNNN.pdf`) |

---

## 6. Plantillas PDF Handlebars (`src/pdf/templates/`)

1. **`inventory-adjustment.hbs`:**
   - Membrete SIRCA con logo, badge `AJU-YYYY-NNNN`, fecha/hora Caracas, usuario responsable, categoría de motivo y justificación global.
   - Tabla con columnas: `#`, `SKU / Producto`, `Lote`, `Teórico`, `Físico`, `Delta (+/-)`, `Costo Unit. ($)`, `Impacto ($)`, `Notas`.
   - Bloque resumen (`Total Entradas`, `Total Salidas`, `Impacto Neto USD`) y bloque de firma/recepción.
2. **`treatment-application-order.hbs`:**
   - Membrete SIRCA con logo, badge `ORD-TRT-YYYY-NNNN` y estado (`Pendiente`, `En Atención`, `Aplicado`, `Cancelado`).
   - Datos del paciente (nombre, cédula, contrato, plan, N° de siniestro de la eventualidad) y médico prescriptor (nombre, especialidad, MPPS, firma digital).
   - Tabla 1: **Medicamentos Ordenados / Aplicados** (nombre, dosis, vía, cant. ordenada, cant. aplicada, estado, indicaciones).
   - Tabla 2 (si `status === APPLIED` y hay materiales): **Materiales Médicos Consumidos en Enfermería**.
   - Signos vitales, notas de enfermería y bloque de firmas (Médico Tratante / Personal de Enfermería).
3. **Actualización menor en `prescription.hbs`:**
   - Resaltar visualmente o separar los ítems con `applicationMode === 'NURSING_ORDER'` bajo una etiqueta `"Aplicación en Enfermería SIRCA"` para que el paciente y la farmacia distingan claramente lo ambulatorio de lo aplicado en sala.

---

## 7. Arquitectura Frontend (`sirca-front-app`)

1. **Inventario (`app/dashboard/inventario/`, `hooks/useInventory.ts`, `components/dashboard/inventory/`):**
   - `useInventory.ts`: recarga selectiva por recurso, soporte de paginación/filtros para `movements` y `adjustments`, acciones `updateBatchStatus`, `createAdjustment`, `downloadAdjustmentPdf`.
   - `InventoryBatchesList.tsx` + `InventoryBatchStatusModal.tsx`: acción por lote para cambiar estado (`ACTIVE` / `QUARANTINE` / `EXPIRED`) con motivo obligatorio.
   - `InventoryMovementsList.tsx`: barra de filtros servidor (`search`, `movementType`, `dateFrom`, `dateTo`) y controles de paginación.
   - `InventoryAdjustmentsList.tsx` + `InventoryAdjustmentModal.tsx` + nueva pestaña `'adjustments'` en `InventoryManager.tsx`: selector de variante con stock teórico automático, entrada de stock físico, cálculo inmediato de delta (+/-) y botón de descarga PDF.
2. **Selector Reutilizable de Stock en Vivo (`components/dashboard/inventory/InventoryVariantPicker.tsx`):**
   - Consulta `GET /inventory/variants/available` con debounce (`250ms`), muestra nombre, concentración/calibre, stock actual, badge de estado (`OK` / `Stock bajo` / `Sin stock`) y alerta de vencimiento próximo.
3. **Panel Médico (`components/dashboard/medical/aps-workspace/ApsPrescriptionTab.tsx`, `useApsConsultationForm.ts`, `ApsConsultationWorkspace.tsx`):**
   - Integra `InventoryVariantPicker` por renglón (conservando botón/opción de texto libre para medicamentos no inventariados).
   - Selector de modalidad (`Récipe Ambulatorio` vs `Aplicación en Enfermería SIRCA`) + campo numérico `quantityRequested` cuando aplica a enfermería.
   - En `ApsConsultationWorkspace.tsx` (cabecera/resumen tras guardar), botón directo para descargar PDF de la Orden de Aplicación de Tratamiento si existen ítems `NURSING_ORDER`.
4. **Panel de Eventualidades (`components/dashboard/eventualities/`):**
   - Nuevos sub-componentes modales (sin inflar `EventualityDetailsPage.tsx`):
     - `EventualityInventoryDispatchModal.tsx`: botón **"Despachar desde Inventario SIRCA"** en la pestaña Consumo; permite agregar múltiples variantes (medicamentos/materiales), valida stock en vivo y muestra vista previa de costo/cobertura.
     - `EventualityInventoryReturnModal.tsx`: botón **"Devolver al Inventario"** en cada fila con `sourceType === 'SIRCA_INVENTORY'` (permite devolución parcial o total con motivo obligatorio).
     - `CreateTreatmentOrderModal.tsx`: botón **"Ordenar Aplicación en Enfermería"** desde el detalle de la eventualidad.
   - Badges visuales en tabla de consumo (`OCR`, `MANUAL`, `SIRCA`) y bloqueo de edición inline sobre cantidad/costo de filas `SIRCA_INVENTORY` (su modificación solo ocurre por devolución auditable).
5. **Panel de Enfermería (`next.config.ts`, `app/dashboard/enfermeria/page.tsx`, `hooks/useNursing.ts`, `components/dashboard/nursing/`, `Sidebar.tsx`):**
   - **Proxy Next.js (`next.config.ts`):** añadir la regla de rewrite `{ source: '/nursing/:path*', destination: '${API_BASE_URL}/nursing/:path*' }` junto a `/inventory/:path*` y `/eventualities/:path*` para enrutar todas las peticiones de `useNursing.ts` al backend.
   - Página protegida con `PagePermissionGuard` (`anyPermissions: ['read:nursing', 'apply:treatments']`) e ítem `"Enfermería"` en `Sidebar.tsx`.
   - `NursingDashboardManager.tsx`: tarjetas KPI (`Pendientes`, `En Atención`, `Aplicadas Hoy`), pestañas de filtro por estado, buscador por paciente/orden/siniestro, botones `Iniciar Atención`, `Ejecutar / Aplicar`, `Descargar PDF` y `Cancelar`.
   - `NursingOrderExecutionModal.tsx`: checklist de medicamentos ordenados (confirmar aplicado y cantidad real), sección dinámica **"Materiales Médicos Utilizados"** alimentada con `InventoryVariantPicker` (`productType = MATERIAL_MEDICO`), captura de signos vitales y notas de enfermería; al confirmar ejecuta `POST /nursing/orders/:id/execute` y muestra confirmación de descuento FEFO + carga a cobertura.

---

## 8. Manejo de Errores, Seguridad y Pruebas

- **Excepciones tipadas:** `EntityNotFoundException`, `InvalidDomainOperationException`, `UnauthorizedDomainException` (`src/common/exceptions/domain-exceptions.ts`) y `ErrorCode` (`src/common/exceptions/error-codes.enum.ts`).
- **Concurrencia:** Todas las escrituras de stock, ajustes, despacho en eventualidades y ejecución de enfermería adquieren `pessimistic_write` en orden determinista (`variantId` ascendente) dentro de `@Transactional()`.
- **Cero PHI en logs:** Los servicios nuevos usan `Logger` registrando únicamente IDs técnicos (`orderId`, `documentId`, `eventualityId`, `variantId`, `movementId`).
- **Estrategia TDD (`AGENTS.md` + `.agents/skills/tdd/SKILL.md`):**
  - Helpers puros (`inventory-adjustment.helper.spec.ts`, `eventuality-inventory.helper.spec.ts`, `nursing-treatment.helper.spec.ts`) probados 100% sin mocks de TypeORM.
  - Pruebas unitarias de servicios (`inventory-adjustments.service.spec.ts`, `inventory-stock.service.spec.ts`, `eventuality-inventory.service.spec.ts`, `nursing-orders-command.service.spec.ts`, `nursing-treatment-execution.service.spec.ts`) cubriendo caminos felices, concurrencia/stock insuficiente, devoluciones parciales/totales, preservación de `SIRCA_INVENTORY` y tope de cobertura.
  - Verificación final obligatoria en ambos repositorios: `npm run audit:lines`, `npm run check-types`, `npm run test`, `npm run build` (`sis-sirca`) y `pnpm exec tsc --noEmit` (`sirca-front-app`).
