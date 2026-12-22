# Cargos Fijos por Tipo de Eventualidad — Especificación de Diseño

## 1. Objetivo y Alcance
Permitir configurar una lista ordenada de **cargos fijos** (`EventualityTypeFixedCharge`) por cada **Tipo de Eventualidad** (`EMERGENCY`, `HOSPITALIZATION`, `APS`, `CONSULTATION`, `STUDY`), de modo que al abrir una nueva eventualidad se precarguen automáticamente como ítems de su Hoja de Consumo (`EventualityExtractionDetail`) dentro de la misma transacción atómica.

### Lenguaje Ubicuo (`GLOSSARY.md`)
- **Eventualidad / Siniestro** → `Eventuality` (`eventualities`)
- **Ítem de Hoja de Consumo** → `EventualityExtractionDetail` (`eventuality_extraction_details`)
- **Servicio Médico / Baremo** → `MedicalService` (`medical_services`)
- **Período de Cobertura** → `ContractCoveragePeriod` (`contract_coverage_periods`)
- **Cargo Fijo por Tipo de Eventualidad** → `EventualityTypeFixedCharge` (`eventuality_type_fixed_charges`)

---

## 2. Decisiones de Diseño Aprobadas
1. **Naturaleza del ítem:** Plantillas de Hoja de Consumo (`EventualityExtractionDetail`) configurables seleccionando obligatoriamente un **Servicio Médico del catálogo** (`MedicalService`), con categoría (`SERVICIO` | `MATERIAL` | `MEDICAMENTO`), cantidad (`NUMERIC(10,3)` > 0), costo unitario USD (`NUMERIC(10,2)` >= 0, inicializado desde el baremo), estado `isActive` y orden `sortOrder`. **No descuentan stock** de inventario SIRCA.
2. **Impacto en cobertura:** Igual que el resto de la Hoja de Consumo (`totalCost = round2(quantity * unitCost)`, `calculatedSalePrice = round2(totalCost * appliedFactor)`).
3. **Momento de carga y cobertura:**
   - Se inyectan al crear la eventualidad en **todos** los puntos de apertura (`createEmergency`, `requestHospitalization`, `createAps`, `scheduleConsultation`, `createGeneralEventuality`, `createFromRequests`, `createStudyLinkedToConsultation`).
   - En eventualidades que nacen en `PENDING_APPROVAL` (p. ej. `HOSPITALIZATION`, o `EMERGENCY`/`APS` al superar el umbral de consumo): los cargos fijos se guardan al crear la eventualidad y se suman a `totalCost` (participando también en el cálculo del umbral), **sin bloquear saldo** hasta que se ejecute `approveEmergency`.
   - En eventualidades que nacen activas (`CLINIC_PROCESS`, `DOCTOR_QUEUE`, `SCHEDULED`) y al aprobar una eventualidad en `approveEmergency`: el bloqueo de cobertura de los cargos fijos se realiza **con tope disponible** (`updateLockedCoverageWithCap`), garantizando que nunca impidan la apertura ni la aprobación si existe excedente a cargo del paciente.
   - En contratos de personal interno (`isInternalStaff`), si el saldo restante es menor al requerido, se respeta el tope disponible sin lanzar error.
4. **Origen, mutabilidad y OCR:**
   - Se añade `ExtractionSourceType.FIXED_CHARGE = 'FIXED_CHARGE'` en `EventualityExtractionDetail`.
   - Los renglones `FIXED_CHARGE` son **editables y eliminables** por el administrador en una eventualidad puntual (`PUT /eventualities/:id/extraction-details`), preservando `sourceType = FIXED_CHARGE` cuando se editan.
   - Al subir o re-procesar una hoja de consumo por OCR en modo `REPLACE`, los renglones `FIXED_CHARGE` se **preservan intactos** (al igual que `MANUAL` y `SIRCA_INVENTORY`).
   - **Snapshot al crear:** Editar, desactivar o eliminar un cargo fijo en Configuración solo afecta a eventualidades futuras; las eventualidades ya existentes mantienen sus valores históricos exactos.
5. **Alcance y Administración UI:** Configuración global por `EventualityType` administrada desde una tarjeta/sección dedicada en **Configuración del Sistema (`/dashboard/configuracion`)**.

---

## 3. Arquitectura

```mermaid
flowchart TD
  UI["Configuración (/dashboard/configuracion)\nEventualityFixedChargesSettingsCard"] -->|"GET/POST/PATCH/DELETE\n/eventualities/config/fixed-charges"| CTRL["EventualityFixedChargeController"]
  CTRL --> SVC["EventualityFixedChargeService"]
  SVC --> DB_FC[("eventuality_type_fixed_charges")]
  SVC -.->|"Opcional: valida FK"| DB_MS[("medical_services")]

  OPEN["Flujos de Apertura de Eventualidad\n(Emergency, Hospitalization, APS,\nConsultation, Study, FromRequests)"] --> TXH["eventuality-fixed-charges-tx.helper\nloadActiveFixedChargesInTx / applyFixedChargesInTx"]
  TXH --> PURE["eventuality-fixed-charges.helper\n(Funciones puras de cálculo y payloads)"]
  TXH --> DB_FC
  TXH --> DB_EED[("eventuality_extraction_details\nsource_type = FIXED_CHARGE")]
  TXH -->|"Si status != PENDING_APPROVAL"| COV["CoveragePeriodService\nupdateLockedCoverageWithCap"]

  APP["approveEmergency"] -->|"Bloqueo con tope"| COV
  OCR["OCR REPLACE / PUT extraction-details"] -->|"Preserva source_type = FIXED_CHARGE"| DB_EED
```

### Cumplimiento de Métricas (`AGENTS.md`)
- Ningún servicio existente recibe nuevas inyecciones en su constructor: `EventualityConsultationService` (5 deps) y `EventualityStudyService` (5 deps) permanecen en el límite de 5, y `EventualityHospitalizationService` en 4, porque invocan el helper transaccional puro `eventuality-fixed-charges-tx.helper.ts` pasando su `EntityManager` activo.
- `EventualityFixedChargeService` tendrá ≤ 2 dependencias (`DataSource` o repositorios tipados) y ≤ 180 líneas.
- `EventualityFixedChargeController` tendrá 1 dependencia y ≤ 110 líneas.

---

## 4. Modelo de Datos y Migración PostgreSQL

### 4.1 Nueva Entidad: `EventualityTypeFixedCharge`
Archivo: `src/eventualities/entities/eventuality-type-fixed-charge.entity.ts`
Tabla: `eventuality_type_fixed_charges`

| Columna | Tipo PostgreSQL | Restricciones / Default | Propiedad TS |
| :--- | :--- | :--- | :--- |
| `id` | `UUID` | PK (`uuid_generate_v4()`) | `id: string` |
| `eventuality_type` | `VARCHAR(30)` | `NOT NULL`, `CHECK IN ('EMERGENCY','HOSPITALIZATION','APS','CONSULTATION','STUDY')` | `eventualityType: EventualityType` |
| `medical_service_id` | `UUID` | `NOT NULL`, FK `FK_etfc_medical_service` → `medical_services(id)` `ON DELETE RESTRICT` | `medicalServiceId: string` |
| `category` | `VARCHAR(30)` | `NOT NULL`, `CHECK IN ('MEDICAMENTO','MATERIAL','SERVICIO')` | `category: ConsumptionCategory` |
| `item_name` | `TEXT` | `NOT NULL` | `itemName: string` |
| `quantity` | `NUMERIC(10, 3)` | `NOT NULL`, default `1.000`, `CHECK > 0` | `quantity: number` |
| `unit_cost` | `NUMERIC(10, 2)` | `NOT NULL`, default `0.00`, `CHECK >= 0` | `unitCost: number` |
| `is_active` | `BOOLEAN` | `NOT NULL`, default `true` | `isActive: boolean` |
| `sort_order` | `INTEGER` | `NOT NULL`, default `0`, `CHECK >= 0` | `sortOrder: number` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` | `createdAt: Date` |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL`, default `now()` | `updatedAt: Date` |

**Índices explícitos:**
- `IDX_etfc_type_active_sort` sobre `(eventuality_type, is_active, sort_order)`
- `IDX_etfc_medical_service_id` sobre `(medical_service_id)`

### 4.2 Actualización de `EventualityExtractionDetail`
Archivo: `src/eventualities/entities/eventuality-extraction-detail.entity.ts`
- Añadir `FIXED_CHARGE = 'FIXED_CHARGE'` al enum `ExtractionSourceType`.
- Actualizar `@Check('CHK_eed_source_type', `"source_type" IN ('OCR', 'MANUAL', 'SIRCA_INVENTORY', 'FIXED_CHARGE')"`)`.

### 4.3 Migración
Archivo: `src/database/migrations/1797957207805-CreateEventualityTypeFixedCharges.ts`
- `up()`:
  1. Crea la tabla `eventuality_type_fixed_charges` con todos los `CHECK`, FK e índices.
  2. Elimina y recrea `CHK_eed_source_type` en `eventuality_extraction_details` agregando `'FIXED_CHARGE'`.
- `down()`:
  1. Actualiza filas con `source_type = 'FIXED_CHARGE'` a `'MANUAL'` antes de restaurar el `CHECK` anterior (evitando fallo en rollback).
  2. Restaura `CHK_eed_source_type` original (`'OCR', 'MANUAL', 'SIRCA_INVENTORY'`).
  3. Elimina la tabla `eventuality_type_fixed_charges`.

---

## 5. Descomposición de Componentes (Backend `sis-sirca`)

### 5.1 Helpers Puros (`src/eventualities/helpers/eventuality-fixed-charges.helper.ts`)
Funciones puras sin dependencias de TypeORM ni NestJS:
- `calculateFixedChargeLineTotal(quantity: number, unitCost: number): number` — retorna `Number((quantity * unitCost).toFixed(2))`.
- `buildFixedChargeExtractionPayloads(eventualityId: string, charges: readonly FixedChargeSnapshotInput[], appliedFactor: number)` — genera:
  - `payloads`: objetos listos para `EventualityExtractionDetail` con `sourceType: ExtractionSourceType.FIXED_CHARGE`, `status: ExtractionStatus.ADDED`, `unitCost`, `totalCost`, `calculatedSalePrice = Number((lineTotal * appliedFactor).toFixed(2))`, `medicalServiceId`, `category`, `itemName`, `quantity`.
  - `totalFixedCost`: suma redondeada a 2 decimales de todos los `totalCost`.
  - `totalFixedSalePrice`: suma redondeada a 2 decimales de todos los `calculatedSalePrice` (equivalente a `round2(totalFixedCost * appliedFactor)`).
- `summarizeFixedChargesCost(charges: readonly Pick<FixedChargeSnapshotInput, 'quantity' | 'unitCost'>[]): number` — suma base antes de crear la eventualidad (útil para el cálculo de umbral en `createEmergency` y `createAps`).

### 5.2 Helper Transaccional (`src/eventualities/helpers/eventuality-fixed-charges-tx.helper.ts`)
- `loadActiveFixedChargesInTx(em: EntityManager, eventualityType: EventualityType): Promise<EventualityTypeFixedCharge[]>`
  - Consulta `eventuality_type_fixed_charges` con `where: { eventualityType, isActive: true }` y `order: { sortOrder: 'ASC', createdAt: 'ASC' }`.
- `applyFixedChargesInTx(em: EntityManager, params: ApplyFixedChargesParams): Promise<ApplyFixedChargesResult>`
  - Parámetros: `{ eventuality, coveragePeriodService, preloadedCharges?, lockCoverage: boolean, alreadyIncludedInTotalCost?: boolean }`.
  - Si no hay cargos activos, retorna `{ details: [], addedCost: 0, addedCoverage: 0 }` sin queries adicionales.
  - Inserta los `EventualityExtractionDetail` en lote (`detailRepo.save(...)`).
  - Si `!alreadyIncludedInTotalCost`: actualiza `eventuality.totalCost = round2(Number(eventuality.totalCost || 0) + totalFixedCost)`.
  - Si `lockCoverage && totalFixedSalePrice > 0`:
    - Ejecuta `coveragePeriodService.updateLockedCoverageWithCap(eventuality.coveragePeriodId, oldLocked, round2(oldLocked + totalFixedSalePrice), em)`.
    - Actualiza `eventuality.reservedCoverageAmount = capRes.actualLockedAmount` y `eventuality.totalCoverageDeducted = capRes.actualLockedAmount`.
  - Persiste la eventualidad actualizada si cambiaron sus totales/cobertura.

### 5.3 Integración en Flujos de Apertura y Aprobación
| Punto de Entrada | Archivo | Comportamiento |
| :--- | :--- | :--- |
| `createEmergency` | `eventualities.service.ts` | Carga cargos fijos antes del cálculo del umbral; suma su costo a `projectedConsumption`; tras guardar la eventualidad, llama `applyFixedChargesInTx` con `lockCoverage: !requiresApproval`. |
| `createAps` | `eventualities.service.ts` | Igual que `createEmergency`: suma al cálculo del umbral; tras guardar, llama `applyFixedChargesInTx` con `lockCoverage: !requiresApproval`. |
| `requestHospitalization` | `eventuality-hospitalization.service.ts` | Nace siempre en `PENDING_APPROVAL`. Tras guardar la eventualidad, llama `applyFixedChargesInTx` con `lockCoverage: false` (actualiza `totalCost` y crea ítems `FIXED_CHARGE` sin bloquear saldo). |
| `scheduleConsultation` | `eventuality-consultation.service.ts` | Nace en `SCHEDULED`. Tras `createConsultationInitialArtifacts`, llama `applyFixedChargesInTx` con `lockCoverage: true`. |
| `createGeneralEventuality` | `eventuality-study.service.ts` | Para cualquier `type !== HOSPITALIZATION`, tras guardar la eventualidad (y los estudios precargados si aplica), llama `applyFixedChargesInTx` con `lockCoverage: true`. |
| `createFromRequests` / `createStudyLinkedToConsultation` | `eventuality-study-linking.helper.ts` | Dentro de `createDerivedStudyOrChildEventualityInTx`, tras `savePreloadedStudyDetails`, llama `applyFixedChargesInTx` con `lockCoverage: true`. |
| `approveEmergency` | `eventualities.service.ts` | Al aprobar una eventualidad `PENDING_APPROVAL`, reemplaza `lockCoverageAmount` por `updateLockedCoverageWithCap(periodId, 0, coverageToLock, manager)` para respetar el tope disponible sin fallar si los cargos fijos superan el saldo restante. |

### 5.4 Preservación en Edición Manual y OCR
- `eventuality-consumption-merge.helper.ts`: `isPreviousOcrExtractionItem` ya retorna `false` para cualquier `sourceType !== OCR` y `!== MANUAL` heredado; se documenta explícitamente y se cubre con test unitario que `FIXED_CHARGE` nunca es reemplazado por OCR.
- `eventuality-finalization.helper.ts`: En `buildUpdatedExtractionPayloads`, conservar `FIXED_CHARGE` tanto desde `prev?.sourceType` como si viene explícito en `it.sourceType === ExtractionSourceType.FIXED_CHARGE`.
- `update-extraction-details.dto.ts`: Permitir `ExtractionSourceType.FIXED_CHARGE` en la validación `@IsEnum(ExtractionSourceType)`.

### 5.5 Servicio CRUD, DTOs, Controlador y Auditoría
- **DTOs** (`src/eventualities/dto/`):
  - `create-fixed-charge.dto.ts`: `eventualityType` (`@IsEnum(EventualityType)`), `category` (`@IsEnum(ConsumptionCategory)`), `itemName` (`@IsString`, `@IsNotEmpty`, `@MaxLength(255)`, `@Transform` trim), `quantity` (`@IsNumber`, `@Min(0.001)`), `unitCost` (`@IsNumber`, `@Min(0)`), `medicalServiceId?` (`@IsOptional`, `@IsUUID()`), `isActive?` (`@IsOptional`, `@IsBoolean()`), `sortOrder?` (`@IsOptional`, `@IsInt()`, `@Min(0)`). Todas las propiedades `readonly` con `@ApiProperty` / `@ApiPropertyOptional`.
  - `update-fixed-charge.dto.ts`: `PartialType(CreateFixedChargeDto)` o campos opcionales explícitos (sin spread de DTO al actualizar entidad).
  - `find-fixed-charges.dto.ts`: `eventualityType?` (`@IsOptional`, `@IsEnum(EventualityType)`), `includeInactive?` (`@IsOptional`, `@Transform` boolean).
- **Servicio** (`src/eventualities/services/eventuality-fixed-charge.service.ts`):
  - `findAll(query)`: lista ordenada por `eventualityType ASC, sortOrder ASC, createdAt ASC`, incluyendo relación `{ medicalService: true }`.
  - `create(dto)`: valida existencia de `medicalServiceId` si fue provisto (`EntityNotFoundException`), calcula `sortOrder` por defecto (última posición del tipo si no se envía), crea y persiste con asignación explícita de propiedades (sin `...dto`).
  - `update(id, dto)`: busca por `id` (`EntityNotFoundException`), valida `medicalServiceId` si cambia, asigna campos explícitamente y guarda.
  - `remove(id)`: busca por `id` (`EntityNotFoundException`) y elimina el registro.
- **Controlador** (`src/eventualities/controllers/eventuality-fixed-charge.controller.ts`):
  - `@Controller('eventualities')`
  - `GET config/fixed-charges` → `@RequirePermissions('read:system-settings', 'manage:system-settings', 'configure:eventualities', 'read:eventualities')`
  - `POST config/fixed-charges` → `@RequirePermissions('manage:system-settings', 'configure:eventualities')`
  - `PATCH config/fixed-charges/:id` (`ParseUUIDPipe`) → `@RequirePermissions('manage:system-settings', 'configure:eventualities')`
  - `DELETE config/fixed-charges/:id` (`ParseUUIDPipe`) → `@RequirePermissions('manage:system-settings', 'configure:eventualities')`
- **Catálogo de Auditoría** (`src/audit-logs/catalog/eventualities.audit-catalog.ts`):
  - Registrar `create`, `update` y `remove` de `EventualityFixedChargeController` bajo `AUDIT_MODULES.EVENTUALITIES` con `entityType: 'EventualityTypeFixedCharge'` y `isClinical: false`.
- **Módulo** (`src/eventualities/eventualities.module.ts`):
  - Registrar `EventualityTypeFixedCharge` en `TypeOrmModule.forFeature`, `EventualityFixedChargeController` en `controllers` (**antes** de `EventualitiesController` para que `config/fixed-charges` preceda a `:id`) y `EventualityFixedChargeService` en `providers`/`exports`.

---

## 6. Diseño Frontend (`sirca-front-app`)

1. **Tipos (`lib/types.ts`)**:
   - Extender `ExtractionSourceType` con `'FIXED_CHARGE'`.
   - Definir interfaces `EventualityTypeFixedCharge`, `CreateFixedChargePayload`, `UpdateFixedChargePayload`.
2. **Hook (`hooks/useEventualityFixedCharges.ts`)**:
   - Encapsula `GET /eventualities/config/fixed-charges?includeInactive=true`, `POST`, `PATCH /:id`, `DELETE /:id` usando el cliente `api` existente.
3. **Configuración del Sistema (`components/dashboard/settings/`)**:
   - Nuevo componente modular `EventualityFixedChargesSettingsCard.tsx` integrado en `SystemSettingsManager.tsx`:
     - Pestañas por tipo de eventualidad: **Emergencia**, **Hospitalización**, **APS**, **Consulta**, **Estudio** (con badge numérico de cargos activos por tipo).
     - Resumen por tipo: cantidad de ítems activos, costo base total USD y consumo estimado con el factor global (`globalFactor`).
     - Tabla de cargos fijos ordenados: nombre (y etiqueta si está vinculado a `MedicalService`), categoría (`SERVICIO` / `MATERIAL` / `MEDICAMENTO`), cantidad, costo unitario USD, subtotal USD, switch rápido activar/desactivar, controles de orden (subir/bajar) y botones editar/eliminar.
     - Modal `FixedChargeFormModal.tsx` para crear/editar:
       - Selector opcional de Servicio Médico del catálogo (`useMedicalServices`), que al elegirse autocompleta nombre, categoría `SERVICIO` y costo base (editables).
       - Campos para categoría, nombre del ítem, cantidad, costo unitario USD y estado activo.
     - Respeto a permisos con `<Can any={['manage:system-settings', 'configure:eventualities']}>`.
4. **Detalle de Eventualidad (`components/dashboard/eventualities/EventualityDetailsPage.tsx`)**:
   - Agregar `'FIXED_CHARGE'` al `sourceFilter` (`Todos`, `OCR`, `Manual`, `Cargo Fijo`, `Inventario SIRCA`).
   - Mostrar badge visual distintivo **"Cargo Fijo"** en las filas con `sourceType === 'FIXED_CHARGE'`.
   - Permitir editar y eliminar estas filas normalmente, preservando `sourceType: 'FIXED_CHARGE'` al guardar `PUT /eventualities/:id/extraction-details`.

---

## 7. Manejo de Errores y Seguridad
- **Excepciones de dominio tipadas**: `EntityNotFoundException` si el cargo fijo o el `medicalServiceId` indicado no existe.
- **Validación estricta de entrada**: `ParseUUIDPipe` en `:id`, `class-validator` con `Min(0.001)` para `quantity` y `Min(0)` para `unitCost`, `@Transform` para recortar cadenas.
- **Cero PHI en logs**: Registrar únicamente identificadores internos (`eventualityId`, `fixedChargeId`, `eventualityType`, conteo de ítems).
- **Integridad transaccional**: La creación de la eventualidad, inserción de cargos fijos y bloqueo de cobertura ocurren dentro de la misma transacción; cualquier error revierte la operación completa.

---

## 8. Estrategia de Pruebas (TDD con Vitest)
1. **Helper puro (`eventuality-fixed-charges.helper.spec.ts`)**:
   - Cálculo de línea decimal (p. ej. `1.5 * 12.33 = 18.50`).
   - Generación de payloads con `sourceType = FIXED_CHARGE`, `status = ADDED`, `calculatedSalePrice` con factor del plan/global.
   - Lista vacía retorna totales en `0` sin payloads.
2. **Helper transaccional (`eventuality-fixed-charges-tx.helper.spec.ts`)**:
   - Inyección en eventualidad activa (`lockCoverage = true`) invoca `updateLockedCoverageWithCap` y actualiza `totalCost`, `reservedCoverageAmount`, `totalCoverageDeducted`.
   - Inyección en eventualidad `PENDING_APPROVAL` (`lockCoverage = false`) crea los ítems y actualiza `totalCost` sin llamar a `updateLockedCoverageWithCap`.
   - Excedente sobre saldo disponible aplica tope sin lanzar error.
3. **Preservación en OCR y edición (`eventuality-consumption-merge.helper.spec.ts`, `eventuality-finalization.service.spec.ts`)**:
   - OCR en modo `REPLACE` preserva ítems `FIXED_CHARGE`.
   - `updateExtractionDetails` preserva `sourceType = FIXED_CHARGE` al editar y permite eliminarlos recalculando totales.
4. **Servicio CRUD y Controlador (`eventuality-fixed-charge.service.spec.ts`, `eventuality-fixed-charge.controller.spec.ts`)**:
   - CRUD completo, validación de `medicalServiceId` inexistente, ordenamiento por defecto.
5. **Integración en flujos de apertura (`eventualities.service.spec.ts`, `eventuality-hospitalization.service.spec.ts`, `eventuality-consultation.service.spec.ts`, `eventuality-study.service.spec.ts`)**:
   - Verificación de inyección automática en apertura y bloqueo con tope en `approveEmergency`.
6. **Auditoría y calidad**:
   - `audit-catalog-coverage.spec.ts`, `npm run audit:lines`, `npm run check-types`, `npm run test`, `npm run build` (backend) y `pnpm tsc --noEmit` / `pnpm build` (frontend).

---

## 9. Fuera de Alcance
- Cargos fijos diferenciados por Plan de Salud o por Clínica prestadora.
- Descuento automático de stock del Inventario SIRCA desde cargos fijos.
- Aplicación retroactiva de cargos fijos a eventualidades ya existentes.
