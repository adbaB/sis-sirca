# Especificación de Diseño — Bloque 4: Fecha de Suspensión (`suspended_at`), Fix de Zona Horaria y Contratos de Empresas

- **Fecha:** 2026-11-26
- **Bloque:** 4 de 5 (Pendientes SIS-SIRCA)
- **Repositorios / Módulos:**
  - Backend (`c:\Users\User\Proyectos\sirca\sis-sirca`, rama `eventuality-emergency`): `src/contracts/`, `src/pdf/`, `src/database/migrations/`
  - Frontend (`c:\Users\User\Proyectos\sirca\sirca-front-app`, rama `add-eventualities`): `components/dashboard/payments/`, `components/dashboard/contracts/`, `components/dashboard/verification/`, `hooks/useContract.ts`, `lib/types.ts`
- **Estado:** Especificación Formal para Aprobación e Implementación

---

## 1. Contexto y Objetivos

El módulo de Contratos (`src/contracts/`) presenta actualmente dos brechas funcionales críticas en producción:

1. **Trazabilidad de Suspensión y Desfase de Zona Horaria (`UTC-4`):**
   - La tabla `contracts` no almacena la fecha exacta en que un contrato pasó a estado `SUSPENDED` (`suspended_at`), impidiendo auditar cuándo ocurrió la suspensión (tanto automática por cron como manual desde administración) y mostrarla en los paneles de detalle, seguimiento y verificación.
   - En `ContractSuspensionCron` (`src/contracts/crons/contract-suspension.cron.ts:158`) y `evaluateOverdueInvoices` (`src/contracts/policies/contract-debt-evaluator.policy.ts:21`), la columna `DATE` `invoices.due_date` se convierte mediante `new Date(inv.dueDate)` (interpretada como `00:00:00Z`) y luego se proyecta a `America/Caracas` (`UTC-4`), retrocediendo al día anterior (`20:00:00-04:00`). Cuando `cutoff_day = 1` o el día 1 de cada mes, una factura del mes en curso con `due_date = YYYY-MM-01` retrocede al mes anterior (`YYYY-(MM-1)-último`) y dispara `isPriorMonth = true`, suspendiendo contratos de forma prematura antes de superar su día de corte.
2. **Creación y Operación de Contratos Corporativos (Empresas):**
   - El backend ya admite `TypeIdentityCard.J` / `G`, `legalRepresentative` y titular sin `planId`, pero `contracts` no distingue explícitamente `INDIVIDUAL` vs `CORPORATE`, `ContractCreationForm.tsx` bloquea el registro exigiendo peso, talla, fecha de nacimiento, ocupación y declaración de salud al titular jurídico, no expone `cutoffDay` en la creación, no ofrece carga masiva de nómina desde Excel/CSV y genera el mismo PDF de persona natural (`contract-affiliation.hbs`).

### Objetivos del Bloque 4
1. **Mantener la regla de corte vigente (`now.day > effectiveCutoffDay`)** — los contratos se suspenden al día siguiente de su `cutoffDay` — y persistir `suspended_at TIMESTAMPTZ` tanto en la suspensión automática por cron como en la suspensión manual, limpiándolo al reactivar o inactivar.
2. **Corregir definitivamente el bug de zona horaria UTC-4** en la comparación de `invoices.due_date` usando normalización calendario (`normalizeDateOnly` + cadenas `YYYY-MM-DD` en `America/Caracas`).
3. **Visualizar `suspendedAt` en Frontend** en `ContractDetails.tsx`, `ContractCardRow.tsx` y `BeneficiaryVerificationManager.tsx`.
4. **Soportar Contratos de Empresas de punta a punta:** columna `contract_type` (`INDIVIDUAL` | `CORPORATE`), flujo corporativo completo en `ContractCreationForm.tsx` (selector o autodetección `J`/`G`, `cutoffDay`, `retentionPercentage`, etiquetas fiscales, `legalRepresentative` obligatorio, omisión de datos biométricos y Paso 3 de Declaración de Salud del titular), **carga masiva de beneficiarios vía Excel/CSV** con plantilla descargable y validación fila por fila, y **plantilla PDF corporativa dedicada (`contract-corporate.hbs`)**.

---

## 2. Diagrama de Arquitectura y Flujos

```mermaid
flowchart TD
    subgraph SUB41 ["Sub-bloque 4.1: Suspensión y Zona Horaria (UTC-4)"]
        CRON["ContractSuspensionCron<br/>(01:00 AM America/Caracas)"] --> HELPER_SUSP["Helper Puro:<br/>contract-suspension.helper.ts<br/>(normalizeDateOnly + YYYY-MM-DD)"]
        HELPER_SUSP --> |"now.day > effectiveCutoffDay<br/>o factura mes previo"| LOCK["Lock Pesimista Contract<br/>status = SUSPENDED<br/>suspended_at = NOW()"]
        MANUAL["PATCH /contracts/:id/suspend<br/>o PATCH /contracts/:id {status: SUSPENDED}"] --> SVC_SUSP["ContractSuspensionService<br/>@Transactional()"]
        SVC_SUSP --> LOCK
        REACT["activate() / renew() / inactivate()"] --> CLEAR["Limpia suspended_at = NULL"]
        LOCK --> UI_SUSP["UI: ContractDetails, ContractCardRow,<br/>BeneficiaryVerificationManager"]
    end

    subgraph SUB42 ["Sub-bloque 4.2: Contratos Corporativos y Carga Masiva"]
        UI_FORM["ContractCreationForm.tsx<br/>(Modo CORPORATE / Auto J-G)"] -->|"Descarga plantilla"| TPL_EP["GET /contracts/corporate/beneficiaries/template"]
        UI_FORM -->|"Sube Excel/CSV"| PARSE_EP["POST /contracts/corporate/beneficiaries/parse-bulk"]
        TPL_EP --> CTRL_CORP["CorporateContractsController"]
        PARSE_EP --> CTRL_CORP
        CTRL_CORP --> SVC_IMP["CorporateBeneficiaryImportService"]
        SVC_IMP --> HELPER_PARSE["Helper Puro:<br/>corporate-beneficiary-parser.helper.ts"]
        SVC_IMP -->|"Preview + errores por fila"| UI_FORM
        UI_FORM -->|"POST /contracts (contractType: CORPORATE)"| SVC_CREATE["ContractCreationService"]
        SVC_CREATE -->|"Valida titular J/G + legalRep + nómina"| DB_CONT[("PostgreSQL: contracts<br/>(contract_type = CORPORATE)")]
        DB_CONT --> PDF_SVC["ContractPdfService +<br/>contract-pdf-data.helper.ts"]
        PDF_SVC -->|"contractType === CORPORATE"| HBS_CORP["contract-corporate.hbs"]
        PDF_SVC -->|"contractType === INDIVIDUAL"| HBS_IND["contract-affiliation.hbs"]
    end
```

---

## 3. Modelo de Datos y Migraciones Exactas (PostgreSQL & TypeORM)

Todas las columnas respetan `snake_case`, tipos estrictos (`TIMESTAMPTZ` para fechas de evento, `VARCHAR` + `CHECK` para discriminadores) y migraciones independientes en `src/database/migrations/`.

### 3.1. Migración 1: `1794300000000-AddSuspendedAtToContracts.ts`
- **Clase:** `AddSuspendedAtToContracts1794300000000`
- **SQL `up`:**
  ```sql
  ALTER TABLE "contracts"
    ADD COLUMN IF NOT EXISTS "suspended_at" TIMESTAMPTZ NULL;

  CREATE INDEX IF NOT EXISTS "IDX_contracts_suspended_at"
    ON "contracts" ("suspended_at")
    WHERE "suspended_at" IS NOT NULL;
  ```
- **SQL `down`:**
  ```sql
  DROP INDEX IF EXISTS "IDX_contracts_suspended_at";
  ALTER TABLE "contracts" DROP COLUMN IF EXISTS "suspended_at";
  ```
- **Nota sobre registros legados:** Los contratos que ya se encuentren en estado `SUSPENDED` antes de la migración conservarán `suspended_at = NULL`. La UI mostrará `"Fecha no registrada"` cuando `status === 'SUSPENDED'` y `suspendedAt` sea `null`, evitando fabricar marcas de tiempo inexactas.

### 3.2. Migración 2: `1794310000000-AddContractTypeToContracts.ts`
- **Clase:** `AddContractTypeToContracts1794310000000`
- **SQL `up`:**
  ```sql
  ALTER TABLE "contracts"
    ADD COLUMN IF NOT EXISTS "contract_type" VARCHAR(20) NOT NULL DEFAULT 'INDIVIDUAL';

  ALTER TABLE "contracts"
    ADD CONSTRAINT "CHK_contracts_contract_type"
    CHECK ("contract_type" IN ('INDIVIDUAL', 'CORPORATE'));

  CREATE INDEX IF NOT EXISTS "IDX_contracts_contract_type"
    ON "contracts" ("contract_type");

  UPDATE "contracts" c
  SET "contract_type" = 'CORPORATE'
  FROM "contract_persons" cp
  INNER JOIN "persons" p ON p."id" = cp."person_id"
  WHERE cp."contract_id" = c."id"
    AND cp."deleted_at" IS NULL
    AND (cp."role" = 'TITULAR' OR cp."is_billing_owner" = true)
    AND p."type_identity_card" IN ('J', 'G')
    AND c."contract_type" = 'INDIVIDUAL';
  ```
- **SQL `down`:**
  ```sql
  DROP INDEX IF EXISTS "IDX_contracts_contract_type";
  ALTER TABLE "contracts" DROP CONSTRAINT IF EXISTS "CHK_contracts_contract_type";
  ALTER TABLE "contracts" DROP COLUMN IF EXISTS "contract_type";
  ```

### 3.3. Cambios en Entidad `Contract` (`src/contracts/entities/contract.entity.ts`)
- Nuevo enum en `src/contracts/enums/contract-type.enum.ts`:
  ```typescript
  export enum ContractType {
    INDIVIDUAL = 'INDIVIDUAL',
    CORPORATE = 'CORPORATE',
  }
  ```
- Nuevos decoradores en `Contract`:
  ```typescript
  @Index('IDX_contracts_contract_type')
  @Column({
    type: 'varchar',
    length: 20,
    default: ContractType.INDIVIDUAL,
    name: 'contract_type',
  })
  contractType: ContractType;

  @Index('IDX_contracts_suspended_at', { where: '"suspended_at" IS NOT NULL' })
  @Column({ type: 'timestamptz', nullable: true, name: 'suspended_at' })
  suspendedAt?: Date | null;
  ```
- Agregar `@Check('CHK_contracts_contract_type', `"contract_type" IN ('INDIVIDUAL', 'CORPORATE')`)` en la entidad `Contract`.

---

## 4. Diseño Detallado — Sub-bloque 4.1: Fecha de Suspensión y Fix de Zona Horaria

### 4.1. Reglas de Negocio Exactas
1. **Regla de corte preservada:** Un contrato `ACTIVE` con facturas del mes en curso pendientes (`PENDING` o `PARTIAL`) **NO** se suspende el propio día de corte (`now.day === effectiveCutoffDay`). Se suspende a partir del día siguiente (`now.day > effectiveCutoffDay`), donde:
   $$\text{effectiveCutoffDay} = \min(\text{contract.cutoffDay} \ ?? \ \text{DEFAULT\_CUTOFF\_DAY},\; \text{now.daysInMonth})$$
2. **Facturas de meses anteriores:** Si existe al menos una factura con saldo adeudado (`totalAmount - retentionAmount - paidAmount > 0`) cuya fecha de vencimiento calendario (`YYYY-MM-DD`) sea estrictamente menor al inicio del mes actual en Caracas (`YYYY-MM-01`), se suspende sin esperar al día de corte del mes en curso.
3. **Fix de Zona Horaria (`UTC-4`):**
   - **Causa raíz:** `Invoice.dueDate` es columna `DATE` sin transformer. Al hacer `new Date('2026-10-01')` y pasarlo a `America/Caracas`, retrocede a `2026-09-30 20:00:00 -04:00`, provocando falsos positivos de `isPriorMonth` el día 1 de cada mes o cuando `cutoffDay = 1`.
   - **Corrección:** Extraer la fecha calendario pura mediante `normalizeDateOnly(inv.dueDate)` (`src/common/utils/date.util.ts`) y comparar cadenas ISO `YYYY-MM-DD` en un helper puro (`src/contracts/helpers/contract-suspension.helper.ts`) y en `evaluateOverdueInvoices` (`src/contracts/policies/contract-debt-evaluator.policy.ts`):
     - `todayStr = now.toFormat('yyyy-MM-dd')`
     - `currentMonthStartStr = now.startOf('month').toFormat('yyyy-MM-dd')`
     - `isOverdue = dueDateStr <= todayStr`
     - `isPriorMonth = dueDateStr < currentMonthStartStr`
     - `qualifies = isPriorMonth || isPastCutoffThisMonth`
   - En la consulta TypeORM de `ContractSuspensionCron`, usar `dueDate: LessThanOrEqual(todayStr as unknown as Date)` (o `QueryBuilder` comparando contra `:todayStr`) en lugar de `nowDate` para alinear con el tipo `DATE` de PostgreSQL sin depender del desfase UTC de la hora del día.
4. **Ciclo de vida de `suspended_at`:**
   - **Suspensión automática (`ContractSuspensionCron`):**
     ```typescript
     await queryRunner.manager.update(Contract, contract.id, {
       status: ContractStatus.SUSPENDED,
       inactivationReason: reason,
       suspendedAt: now.toJSDate(),
     });
     ```
   - **Suspensión manual (`ContractSuspensionService.suspendManual`):**
     - Nuevo sub-servicio `src/contracts/services/contract-suspension.service.ts` (`<= 120` líneas, con `@Transactional()` y bloqueo `pessimistic_write` sobre `Contract`).
     - Valida que el contrato exista y esté en `ContractStatus.ACTIVE` (si ya está `SUSPENDED` o `INACTIVE`, lanza `InvalidDomainOperationException` / `BadRequestException` descriptiva).
     - Actualiza `status = ContractStatus.SUSPENDED`, `suspendedAt = getCaracasNow().toJSDate()`, `inactivationReason = dto?.reason?.trim() || 'Suspendido manualmente por administración'`.
     - Nuevo DTO `src/contracts/dto/suspend-contract.dto.ts` (`@ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500)` con `@Transform` trim).
     - Nuevo endpoint dedicado `PATCH /contracts/:id/suspend` (con `@Param('id', ParseUUIDPipe)` y `@RequirePermissions('update:contracts')`) en el controlador segregado `ContractSuspensionController` (ver Sección 6).
     - **Compatibilidad hacia atrás:** En `ContractLifecycleService.update(id, dto)`, si `dto.status === ContractStatus.SUSPENDED && contract.status !== ContractStatus.SUSPENDED`, validar `contract.status === ContractStatus.ACTIVE`, asignar `contract.suspendedAt = getCaracasNow().toJSDate()` y `contract.inactivationReason = dto.inactivationReason || 'Suspendido manualmente por administración'` (sin incrementar las dependencias del constructor de `ContractLifecycleService`), garantizando que cualquier consumidor legado de `PATCH /contracts/:id` persista `suspendedAt`.
     - **Coordinación con Bloque 3 (`isInternalStaff`):** Las consultas de `ContractSuspensionCron` deben preservar el filtro `isInternalStaff: false` introducido en el Bloque 3 para que los contratos internos de personal SIRCA sigan exentos de suspensión automática por mora.
   - **Limpieza de `suspended_at` en transiciones salientes:**
     - `ContractLifecycleService.activate()`: al reactivar (`status = ACTIVE`), asignar `suspendedAt = null` junto a `inactivationReason = null` y `reactivationEligibleAt = null`.
     - `ContractLifecycleService.renew()`: al renovar un contrato que estaba `SUSPENDED` (o `INACTIVE`), asignar `suspendedAt = null`.
     - `ContractLifecycleService.inactivate()`: al pasar a `INACTIVE`, asignar `suspendedAt = null`.
     - `ContractLifecycleService.update()`: si cambia el estado a `ACTIVE` por `PATCH`, no permitir saltar reglas de reactivación de `SUSPENDED` (si hoy no lo permite o si cambia, mantener consistencia limpiando `suspendedAt = null` solo cuando deja de estar `SUSPENDED`).

### 4.2. Contratos de Respuesta y Frontend (Sub-bloque 4.1)
- **`ContractVerificationService` (`src/contracts/services/contract-verification.service.ts` y `person-verification.interface.ts`):**
  - Exponer `suspendedAt?: Date | null` en `BeneficiaryContractItem`, `OwnerContractItem` y `ContractVerificationResult.contract`.
- **Frontend (`sirca-front-app`):**
  - `lib/types.ts`: añadir `suspendedAt?: string | Date | null` y `contractType?: 'INDIVIDUAL' | 'CORPORATE'` en `Contract`, `BeneficiaryContractItem`, `OwnerContractItem` y `ContractVerificationResult['contract']`.
  - `hooks/useContract.ts`: actualizar `suspendContract(reason?: string)` para llamar `PATCH /contracts/${id}/suspend` con `{ reason }` (y permitir motivo opcional en el modal de `ContractDetails.tsx`).
  - `ContractDetails.tsx`:
    - En el banner *Contrato en Estado Suspendido*, mostrar fecha y hora exacta de suspensión (`Suspendido el DD/MM/YYYY a las HH:mm`) cuando `contract.suspendedAt` exista (o `"Fecha de suspensión no registrada (legado)"` si es `null`).
    - Agregar chip en el encabezado o tarjeta de estado cuando `contract.status === 'SUSPENDED'`.
  - `ContractCardRow.tsx`:
    - Cuando `contract.status === 'SUSPENDED' && contract.suspendedAt`, mostrar píldora compacta `Suspendido: DD/MM/YYYY`.
  - `BeneficiaryVerificationManager.tsx`:
    - En el banner de suspensión tanto de `PersonResultView` como de `ContractResultView`, mostrar la fecha de suspensión (`formatDate(contract.suspendedAt)`) cuando esté disponible.

---

## 5. Diseño Detallado — Sub-bloque 4.2: Contratos de Empresas, Carga Masiva y PDF Corporativo

### 5.1. Reglas de Negocio de Contrato Corporativo
1. **Identificación y Coherencia de `contractType`:**
   - Todo contrato posee `contractType`: `'INDIVIDUAL'` (default) o `'CORPORATE'`.
   - En `ContractCreationService.createFull` + `validateContractAffiliates`:
     - Si `dto.contractType === ContractType.CORPORATE` (o si no se envía `contractType` y el `TITULAR`/`isBillingOwner` tiene `typeIdentityCard` `'J'` o `'G'`, se resuelve `effectiveContractType = ContractType.CORPORATE`):
       1. El `TITULAR` (empresa contratante) **debe** tener `typeIdentityCard` igual a `'J'` o `'G'`.
       2. El `TITULAR` **debe** tener `legalRepresentative` no vacío (`Representante Legal` obligatorio).
       3. El `TITULAR` corporativo **no** puede tener `planId` asignado (si se enviara, se rechaza con `BadRequestException`), y actúa como `role = PersonRole.TITULAR` con `isBillingOwner = true`.
       4. Se **omiten** completamente `birthDate`, `gender`, `weight`, `height`, `occupation` y `healthDeclarations` para el `TITULAR` corporativo. (En `ContractCreationService.createFull`, si el `TITULAR` es corporativo, no crear filas de `HealthDeclaration` ni ejecutar `detectAndPersistExclusions` sobre la persona jurídica).
       5. El contrato corporativo **debe** incluir **al menos un beneficiario (`role = PersonRole.AFILIADO`)** con `planId`, `birthDate`, `weight` y `height` válidos.
     - Si `dto.contractType === ContractType.INDIVIDUAL`, no se permite que el titular sea `J` o `G` a menos que explícitamente se marque como corporativo (en frontend la selección de `J`/`G` cambia el tipo a `CORPORATE` automáticamente).
2. **DTOs (`src/contracts/dto/`):**
   - `CreateContractDto` y `CreateContractFullDto`: agregar `@IsOptional() @IsEnum(ContractType) @ApiPropertyOptional({ enum: ContractType, default: ContractType.INDIVIDUAL }) contractType?: ContractType`.
   - `AffiliatePersonDto`: añadir `@Transform(({ value }) => typeof value === 'string' ? value.trim() : value)` en campos de texto clave y mantener `birthDate`/`weight`/`height` opcionales cuando `!o.planId` (ya soportado por `@ValidateIf`). Validar `legalRepresentative` como obligatorio en `validateContractAffiliates` cuando el contrato es corporativo.
   - `FindContractDto`: agregar filtro opcional `@IsOptional() @IsEnum(ContractType) contractType?: ContractType` para filtrar contratos corporativos vs individuales en listados y `ContractQueryRepository`.

### 5.2. Carga Masiva de Beneficiarios (Excel `.xlsx` y CSV `.csv`)
- **Librería:** Reutilizar `exceljs` (ya instalada en `package.json` y usada en `src/reports/`) para generación de la plantilla `.xlsx` y lectura de hojas `.xlsx`; para `.csv`, parser RFC-4180 puro en TypeScript (tolerante a delimitadores `,` o `;`, comillas dobles y BOM UTF-8).
- **Plantilla Descargable (`GET /contracts/corporate/beneficiaries/template`):**
  - Archivo `plantilla-beneficiarios-corporativos.xlsx` con 3 hojas:
    1. **`Beneficiarios`** (cabeceras en fila 1, ejemplo ilustrativo en fila 2 marcado/comentado para reemplazar):
       | Columna | Cabecera | Obligatorio | Formato / Regla |
       | :--- | :--- | :---: | :--- |
       | A | `Tipo Doc` | Sí | `V`, `E`, `P`, `C`, `PN` |
       | B | `Nro Documento` | Sí | Solo dígitos/código (sin prefijo `V-`, aunque el parser limpia `V-12345678` si lo incluyen) |
       | C | `Nombre Completo` | Sí | Texto |
       | D | `Fecha Nacimiento` | Sí | `YYYY-MM-DD` o `DD/MM/YYYY` o fecha Excel |
       | E | `Genero` | Sí | `M` / `F` (acepta `Masculino` / `Femenino`) |
       | F | `Plan` | Sí | Nombre exacto del plan activo (insensible a mayúsculas/tildes) |
       | G | `Parentesco` | No | Valores de `Parentesco` (default `OTRO`) |
       | H | `Peso (kg)` | Sí | Número `> 0` (acepta coma o punto decimal) |
       | I | `Talla (m)` | Sí | Número `> 0` (si `> 10`, normaliza cm → m dividiendo entre 100) |
       | J | `Telefono` | No | Ej. `04121234567` o `+584121234567` |
       | K | `Correo` | No | Email válido si se indica |
       | L | `Direccion` | No | Texto |
       | M | `Ciudad` | No | Texto |
       | N | `Estado` | No | Texto |
       | O | `Ocupacion` | No | Texto |
    2. **`Planes Disponibles`**: lista en vivo desde BD de planes `ACTIVE` (`Nombre`, `Edad Mínima`, `Edad Máxima`, `Meses Mínimos`, `Tarifa Mensual $`, `Cobertura $`).
    3. **`Instrucciones`**: guía breve de llenado y ejemplos válidos.
- **Endpoint de Validación y Vista Previa (`POST /contracts/corporate/beneficiaries/parse-bulk`):**
  - Controlador segregado: `CorporateContractsController` (`src/contracts/controllers/corporate-contracts.controller.ts`, `@Controller('contracts')`).
  - Seguridad: `@RequirePermissions('create:contracts', 'update:contracts')`.
  - Carga de archivo: `FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 }, fileFilter })` aceptando únicamente `.xlsx` (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) y `.csv` (`text/csv`, `application/csv`, `application/vnd.ms-excel`).
  - Límites operativos: máximo **500 filas** por carga para proteger memoria y tiempo de respuesta.
  - **Validaciones por fila (sin abortar el lote):**
    1. Validación sintáctica y de rango en el helper puro `corporate-beneficiary-parser.helper.ts` (campos requeridos, formato de documento, fecha válida no futura, género, peso/talla > 0, email si está presente, coincidencia con catálogo de `Plan` activos, rango de edad del plan `minAge`/`maxAge`/`minMonths` calculado a la fecha actual en Caracas, y duplicados dentro del mismo archivo).
    2. Validación contra BD en `CorporateBeneficiaryImportService` (una sola consulta batch `WHERE identity_card IN (...)` + relaciones activas, cero N+1):
       - Si el documento ya es `AFILIADO` en un contrato `ACTIVE` o `SUSPENDED` → **Error bloqueante** indicando el código del contrato existente.
       - Si la persona ya existe en `persons` sin afiliación activa → **Advertencia informativa (`warnings`)** indicando que se reutilizará/actualizará la ficha existente.
  - **Respuesta tipada (`BulkBeneficiaryParseResultDto` / interface):**
    ```typescript
    export interface BulkBeneficiaryRowResult {
      readonly rowNumber: number;
      readonly status: 'VALID' | 'ERROR';
      readonly errors: readonly string[];
      readonly warnings: readonly string[];
      readonly beneficiary: ParsedBulkBeneficiary | null;
    }
    ```
    Incluye `totalRows`, `validCount`, `errorCount`, `rows` y `validBeneficiaries` listos para que el frontend los previsualice y añada a `beneficiaries` en Paso 4 (y luego `ContractCreationService.createFull` los persista en una única transacción `@Transactional()`).

### 5.3. Plantilla PDF Corporativa (`src/pdf/templates/contract-corporate.hbs`)
- **Enrutamiento en `ContractPdfService`:**
  - Extraer la lógica pura de armado de datos (`buildTitularData`, `buildBeneficiariesList`, `buildHealthQuestions`, `buildContractedPlansList`, etc.) a `src/contracts/helpers/contract-pdf-data.helper.ts` para dejar `ContractPdfService` en `< 200` líneas.
  - Determinar plantilla:
    ```typescript
    const isCorporate =
      fullContract.contractType === ContractType.CORPORATE ||
      titularCp?.person?.typeIdentityCard === TypeIdentityCard.J ||
      titularCp?.person?.typeIdentityCard === TypeIdentityCard.G;
    const templateName = isCorporate ? 'contract-corporate' : 'contract-affiliation';
    ```
  - En `ContractPdfTemplateData`, incluir `contractType`, `cutoffDay` y `retentionPercentageFormatted` para renderizar en el documento corporativo.
- **Estructura de `contract-corporate.hbs`:**
  1. **Hoja 1 — Planilla Corporativa de Afiliación:**
     - Header con logo SIRCA, `contractCode`, `affiliationDateFormatted`, `startDateFormatted`, `expirationDateFormatted`, **Día de Corte (`cutoffDay`)** y **Retención ISLR (`retentionPercentage`)**.
     - Bloque **Datos de la Empresa Contratante (Persona Jurídica):** Razón Social, RIF (`J-...`/`G-...`), Representante Legal, Dirección Fiscal, Ciudad, Estado, Zona Postal, Teléfonos y Correo. (Sin fecha de nacimiento, edad, peso, talla ni ocupación).
     - Bloque **Resumen de Planes Contratados** (`contractedPlansList`) con totales consolidados.
     - Bloque **Asesor / Promotor**.
     - Declaración Jurada del Representante Legal y Declaración Jurada de Origen y Destino de Fondos + Bloque de firma del **Representante Legal (y Sello Húmedo de la Empresa)** y **Asesor SIRCA** (sin casillas de huellas dactilares de persona natural ni cuestionario de salud del titular jurídico).
  2. **Contrato Corporativo y Condiciones Generales:**
     - Comparecencia legal redactada para Persona Jurídica (`la sociedad mercantil {{titular.name}}, identificada con RIF {{titular.typeIdentityCard}}-{{titular.identityCard}}, representada legalmente por {{titular.legalRepresentative}}, quien en lo sucesivo se denominará LA CONTRATANTE`).
     - Cláusula de Forma de Pago adaptada al **día de corte (`cutoffDay`)** y mención de **retención ISLR (`retentionPercentage%`)** cuando aplique.
     - Cláusula de Nómina de Beneficiarios (altas y bajas corporativas).
  3. **Anexo 1 — Nómina de Beneficiarios / Empleados Cubiertos:**
     - Tabla paginable (`thead { display: table-header-group; }`) con todos los beneficiarios incluidos, plan, cobertura, parentesco/cargo, documento, fecha de nacimiento, edad, sexo, peso, talla y cuota mensual.
  4. **Anexo 2 — Documentos Consignados Corporativos:**
     - Checklist de documentos de la empresa (RIF vigente, Acta Constitutiva / Registro Mercantil, C.I. del Representante Legal, Nómina sellada) + tabla de documentos por beneficiario.

### 5.4. Flujo Frontend (`ContractCreationForm.tsx` y Subcomponentes)
Para evitar seguir ampliando `ContractCreationForm.tsx` (`2084` líneas), la nueva UI se encapsula en subcomponentes dedicados en `components/dashboard/payments/`:
1. **`CorporateContractFields.tsx`** (selector visual *Individual / Familiar* vs *Corporativo / Empresa* en Paso 1 + input numérico `cutoffDay` `1..31` con valor por defecto `5`).
2. **`BulkBeneficiaryImportPanel.tsx`** (panel colapsable / pestaña en Paso 4 con: descarga de plantilla `.xlsx`, selector de archivo `.xlsx`/`.csv`, estado de carga, resumen numérico `Válidos / Con Error`, tabla de vista previa con detalle de errores por fila y botón *"Agregar N beneficiarios válidos al contrato"*).
3. **Ajustes en `ContractCreationForm.tsx`:**
   - Estado `contractType: 'INDIVIDUAL' | 'CORPORATE'` (default `'INDIVIDUAL'`) y `cutoffDay: number | string` (default `'5'`).
   - Sincronización bidireccional inteligente:
     - Al elegir `'CORPORATE'` en Paso 1 → setea `titularTypeIdentity = 'J'` (si era natural), limpia `titularPlanId = ''`, `titularBirthDate = ''`, `titularWeight = ''`, `titularHeight = ''`, `titularOccupation = ''`, y fija `titularIsBillingOwner = true`.
     - Al seleccionar `'J'` o `'G'` en el selector `Tipo Doc.` del Paso 2 → cambia `contractType` a `'CORPORATE'` automáticamente.
   - **Paso 2 en modo `CORPORATE`:**
     - Selector `Tipo Doc.` limitado a `J` y `G` (o mantiene `IDENTITY_TYPES` permitiendo cambio a natural para volver a Individual).
     - Etiquetas dinámicas: `Razón Social *`, `R.I.F. *`, `Dirección Fiscal *`, `Representante Legal *` (validado como obligatorio en `validateStep2()`).
     - Oculta: `Fecha de Nacimiento`, `Género`, `Plan del Titular`, `Peso`, `Estatura`, `Ocupación` y checkbox `¿Es titular de factura?` (siempre `true`).
   - **Paso 3 omitido en modo `CORPORATE`:**
     - Indicador superior dinámico: en `CORPORATE` muestra 4 pasos (`1. Contrato`, `2. Empresa`, `3. Beneficiarios / Nómina`, `4. Resumen`) o mantiene numeración interna saltando `step 2 -> step 4` y `step 4 -> step 2` sin mostrar Declaración de Salud del titular.
     - En `handleSubmit`: si `contractType === 'CORPORATE'`, envía `contractType: 'CORPORATE'`, `cutoffDay: Number(cutoffDay) || 5`, y en `titularAffiliate` envía `role: 'TITULAR'`, `isBillingOwner: true`, `planId: undefined`, `birthDate: undefined`, `weight: undefined`, `height: undefined`, `occupation: undefined`, `healthDeclarations: []`, `exclusions: undefined`.
   - **Paso 4 en modo `CORPORATE` (y disponible también como opción de carga masiva):**
     - Selector de modo de ingreso: **Ingreso Manual** | **Carga Masiva (Excel / CSV)**.
     - Default de parentesco en manual: `'OTRO'` cuando `contractType === 'CORPORATE'`.
     - Evita duplicados al confirmar la carga masiva contra `beneficiaries` ya presentes en el formulario (alertando o reemplazando según confirmación).

---

## 6. Cumplimiento de Estándares `AGENTS.md` (Descomposición y Límites)

Los archivos existentes `contracts.controller.ts` (`276L`), `contract-lifecycle.service.ts` (`463L`), `contract-pdf.service.ts` (`449L`) y `contract-creation.service.ts` (`341L`) ya superan los límites recomendados/duros de `AGENTS.md`. Por ello:

| Componente | Estrategia `AGENTS.md` | Tamaño Objetivo |
| :--- | :--- | :--- |
| `src/contracts/controllers/corporate-contracts.controller.ts` *(nuevo)* | Controlador segregado con `@Controller('contracts')` para `GET corporate/beneficiaries/template` y `POST corporate/beneficiaries/parse-bulk`, registrado antes de `ContractsController` para evitar colisión con `@Get(':id')`. | ≤ 100L |
| `src/contracts/controllers/contract-suspension.controller.ts` *(nuevo)* | Controlador segregado con `@Controller('contracts')` para `PATCH :id/suspend` con `@Param('id', ParseUUIDPipe)`, evitando ampliar `contracts.controller.ts` (`276L`). | ≤ 50L |
| `src/contracts/helpers/contract-suspension.helper.ts` *(nuevo)* | Funciones puras para `calculateEffectiveCutoffDay`, `evaluateQualifyingOverdueInvoices`, `formatSuspensionReason` (100% libre de NestJS/TypeORM). | ≤ 100L |
| `src/contracts/services/contract-suspension.service.ts` *(nuevo)* | Sub-servicio `@Injectable()` con `@Transactional()` y bloqueo pesimista para `suspendManual` y actualización compartida de estado. | ≤ 120L |
| `src/contracts/helpers/contract-pdf-data.helper.ts` *(nuevo)* | Extrae de `ContractPdfService` los métodos puros de armado de plantilla (`buildTitularData`, `buildBeneficiariesList`, `buildHealthQuestions`, `buildTitularRow`, `buildBeneficiariesSummary`, `buildContractedPlansList`, `buildAllMembers`, `resolveContractTemplateName`). Reduce `ContractPdfService` de `449L` a `~160L`. | Helper ≤ 240L; `ContractPdfService` ≤ 180L |
| `src/contracts/helpers/corporate-beneficiary-parser.helper.ts` *(nuevo)* | Parseo puro de `.xlsx` (ExcelJS) y `.csv` (RFC-4180), normalización de cabeceras, fechas, género, talla/peso y validación sintáctica por fila. | ≤ 240L |
| `src/contracts/services/corporate-beneficiary-import.service.ts` *(nuevo)* | Orquesta lectura contra BD (`Plan`, `ContractPerson`) en batch y genera plantilla `.xlsx`. | ≤ 200L |
| `src/contracts/helpers/contract-validator.helper.ts` *(editado)* | Amplía `validateContractAffiliates(affiliates, contractType)` validando reglas corporativas sin exceder ~130L. | ≤ 140L |
| `src/contracts/helpers/contract-affiliate-persistence.helper.ts` *(nuevo)* | Extrae de `ContractCreationService` la construcción/actualización explícita de `Person`, `ContractPerson`, `HealthDeclaration` y `AffiliationHistory` por cada afiliado (cero `...dto` spread), reduciendo `contract-creation.service.ts` de `341L` a `≤ 240L`. | Helper ≤ 180L |
| `src/contracts/services/contract-creation.service.ts` *(editado)* | Orquesta la transacción `@Transactional()`, asigna `contractType` explícitamente, pasa `contractType` a `validateContractAffiliates` y delega el armado/persistencia por afiliado al helper anterior, quedando por debajo del límite duro de `300L`. | ≤ 240L |

### Manejo de Errores y Cero-PHI
- Usar `EntityNotFoundException`, `InvalidDomainOperationException` (`src/common/exceptions/domain-exceptions.ts`) y `BadRequestException` según convención del módulo `contracts`.
- **Cero PHI en logs:** Al loguear errores de parseo de carga masiva o suspensiones, registrar únicamente `contractId`, `contractCode`, `rowNumber` y códigos/tipos de error; **nunca** registrar nombres completos, cédulas, teléfonos, correos ni diagnósticos de los beneficiarios del archivo.

---

## 7. Estrategia de Pruebas (TDD)

1. **`src/contracts/tests/contract-suspension.helper.spec.ts`:**
   - Caso crítico UTC-4: factura `dueDate = '2026-10-01'` evaluada el `2026-10-01 01:00 America/Caracas` con `cutoffDay = 1` → **NO** debe clasificar como mes previo ni suspender el día 1.
   - Misma factura evaluada el `2026-10-02 01:00 America/Caracas` (`now.day > cutoffDay`) → **SÍ** debe suspender.
   - Contrato con `cutoffDay = 5` evaluado el día 5 → **NO** suspende; día 6 → **SÍ** suspende.
   - Contrato con `cutoffDay = 31` en febrero (28 días) → `effectiveCutoffDay = 28`, suspende el 1 de marzo (o factura de mes anterior).
   - Factura de mes anterior (`'2026-09-05'`) evaluada el `2026-10-01` → **SÍ** suspende aunque `cutoffDay = 15`.
2. **`src/contracts/crons/contract-suspension.cron.spec.ts`:**
   - Verifica que `manager.update` recibe `suspendedAt: expect.any(Date)` cuando suspende.
   - Verifica caso límite `cutoffDay = 1` en fecha `YYYY-MM-01` con `dueDate` como string `'YYYY-MM-01'` y como `Date('YYYY-MM-01T00:00:00.000Z')`.
3. **`src/contracts/tests/contract-suspension.service.spec.ts`:**
   - Suspensión manual exitosa de contrato `ACTIVE` → establece `SUSPENDED`, `suspendedAt` y motivo.
   - Rechazo cuando el contrato ya está `SUSPENDED` o `INACTIVE`, o no existe.
4. **`src/contracts/tests/contract-lifecycle.service.spec.ts`:**
   - Verificar que `activate()` y `renew()` limpian `suspendedAt = null` al reactivar un contrato `SUSPENDED`.
   - Verificar que `update()` con `{ status: ContractStatus.SUSPENDED }` delega a `ContractSuspensionService.suspendManual()`.
5. **`src/contracts/tests/corporate-beneficiary-parser.helper.spec.ts`:**
   - Parseo de `.xlsx` generado por `ExcelJS` y `.csv` con `,` y `;` + BOM UTF-8.
   - Normalización de documentos (`V-12345678` → `V` + `12345678`), fechas (`YYYY-MM-DD`, `DD/MM/YYYY`, `Date`), talla en cm (`170` → `1.70`), comas decimales (`70,5` → `70.5`).
   - Detección de errores por fila: campos vacíos, plan inexistente, edad fuera de rango del plan, duplicados dentro del mismo archivo.
6. **`src/contracts/tests/corporate-beneficiary-import.service.spec.ts`:**
   - Validación en batch contra contratos `ACTIVE`/`SUSPENDED` existentes (marca error en la fila afectada).
   - Generación de plantilla `.xlsx` válida legible por `ExcelJS`.
7. **`src/contracts/tests/contract-validator.helper.spec.ts` y `contract-pdf-data.helper.spec.ts`:**
   - Validación de contrato `CORPORATE`: exige `J`/`G`, exige `legalRepresentative`, exige ≥1 `AFILIADO`, rechaza `planId` en titular, permite omitir datos físicos/salud del titular.
   - Enrutamiento de plantilla PDF `'contract-corporate'` vs `'contract-affiliation'` y armado de datos corporativos sin campos biométricos en titular.
