# Plan de Implementación — Bloque 4: Fecha de Suspensión (`suspended_at`), Fix de Zona Horaria y Contratos de Empresas

- **Fecha:** 2026-11-26
- **Spec de Referencia:** [2026-11-26-bloque4-suspension-contratos-empresas-design.md](file:///c:/Users/User/Proyectos/sirca/sis-sirca/docs/superpowers/specs/2026-11-26-bloque4-suspension-contratos-empresas-design.md)
- **Repositorios:**
  - Backend: `c:\Users\User\Proyectos\sirca\sis-sirca` (rama `eventuality-emergency`)
  - Frontend: `c:\Users\User\Proyectos\sirca\sirca-front-app` (rama `add-eventualities`)

---

## Resumen de Fases y Migraciones

| Fase | Alcance | Migraciones / Entregables Clave |
| :--- | :--- | :--- |
| **Fase 1** | Base de Datos, Entidad y Enums | `1794300000000-AddSuspendedAtToContracts.ts`, `1794310000000-AddContractTypeToContracts.ts`, `ContractType`, `Contract` |
| **Fase 2** | Suspensión (`suspended_at`) + Fix Zona Horaria UTC-4 | `contract-suspension.helper.ts`, `contract-debt-evaluator.policy.ts`, `ContractSuspensionCron`, `ContractSuspensionService`, `ContractSuspensionController`, `ContractLifecycleService`, `ContractVerificationService` |
| **Fase 3** | Validación Corporativa y Carga Masiva Excel/CSV | `corporate-beneficiary-parser.helper.ts`, `CorporateBeneficiaryImportService`, `CorporateContractsController`, `contract-validator.helper.ts`, `ContractCreationService` |
| **Fase 4** | Plantilla PDF Corporativa y Refactor `ContractPdfService` | `contract-pdf-data.helper.ts`, `ContractPdfService`, `src/pdf/templates/contract-corporate.hbs` |
| **Fase 5** | Frontend: `suspendedAt` + Flujo Empresas + Carga Masiva | `lib/types.ts`, `hooks/useContract.ts`, `CorporateContractFields.tsx`, `BulkBeneficiaryImportPanel.tsx`, `ContractCreationForm.tsx`, `ContractDetails.tsx`, `ContractCardRow.tsx`, `BeneficiaryVerificationManager.tsx` |
| **Fase 6** | Verificación Final Backend y Frontend | `audit:lines`, `check-types`, `test`, `build`, `tsc --noEmit` |

---

## Fase 1 — Esquema de Base de Datos y Entidad `Contract`

### Archivos a crear / modificar
1. **Crear** `src/contracts/enums/contract-type.enum.ts`:
   - Exportar `enum ContractType { INDIVIDUAL = 'INDIVIDUAL', CORPORATE = 'CORPORATE' }`.
2. **Crear** `src/database/migrations/1794300000000-AddSuspendedAtToContracts.ts`:
   - `up`: `ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "suspended_at" TIMESTAMPTZ NULL;` + índice parcial `"IDX_contracts_suspended_at"` (`WHERE "suspended_at" IS NOT NULL`).
   - `down`: `DROP INDEX IF EXISTS "IDX_contracts_suspended_at"; ALTER TABLE "contracts" DROP COLUMN IF EXISTS "suspended_at";`.
3. **Crear** `src/database/migrations/1794310000000-AddContractTypeToContracts.ts`:
   - `up`: `ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "contract_type" VARCHAR(20) NOT NULL DEFAULT 'INDIVIDUAL';`, constraint `"CHK_contracts_contract_type"` (`IN ('INDIVIDUAL', 'CORPORATE')`), índice `"IDX_contracts_contract_type"`, y `UPDATE` de backfill para contratos existentes cuyo titular/billing owner tenga `type_identity_card IN ('J', 'G')`.
   - `down`: eliminar índice, constraint y columna en orden inverso.
4. **Modificar** `src/contracts/entities/contract.entity.ts`:
   - Agregar `@Check('CHK_contracts_contract_type', ...)` y columnas `contractType` (`contract_type`) y `suspendedAt` (`suspended_at`).
5. **Modificar** DTOs:
   - `src/contracts/dto/create-contract.dto.ts`: agregar `@IsOptional() @IsEnum(ContractType) @ApiPropertyOptional(...) contractType?: ContractType`.
   - `src/contracts/dto/create-contract-full.dto.ts`: agregar `@IsOptional() @IsEnum(ContractType) @ApiPropertyOptional(...) contractType?: ContractType`.
   - `src/contracts/dto/find-contract.dto.ts`: agregar `@IsOptional() @IsEnum(ContractType) @ApiPropertyOptional(...) contractType?: ContractType`.
   - **Crear** `src/contracts/dto/suspend-contract.dto.ts`: clase con `readonly reason?: string` (`@IsOptional()`, `@IsString()`, `@MaxLength(500)`, `@Transform` trim, `@ApiPropertyOptional`).

### Verificación Fase 1
```powershell
pnpm run check-types
```

---

## Fase 2 — Suspensión (`suspended_at`) y Fix Zona Horaria UTC-4 (TDD)

### Paso 2.1 — Helper Puro y Policy (Red → Green)
1. **Crear** `src/contracts/tests/contract-suspension.helper.spec.ts` con pruebas para:
   - `calculateEffectiveCutoffDay(cutoffDay, daysInMonth)` (manejo de default `5` y meses de 28/29/30 días).
   - `evaluateQualifyingOverdueInvoices(invoicesWithDebt, now)`:
     - `dueDate = '2026-10-01'` (string) y `new Date('2026-10-01T00:00:00.000Z')` evaluados el `2026-10-01T01:00:00-04:00` con `cutoffDay = 1` → devuelve `[]` (NO es mes previo y `now.day === 1`).
     - Mismos datos el `2026-10-02T01:00:00-04:00` → devuelve la factura (pasa `now.day > 1`).
     - `dueDate = '2026-09-30'` evaluada el `2026-10-01` con `cutoffDay = 15` → devuelve la factura (`isPriorMonth = true`).
   - `formatSuspensionReason(effectiveCutoffDay, overdueCount)`.
2. **Crear** `src/contracts/helpers/contract-suspension.helper.ts` (≤ 100 líneas) usando `normalizeDateOnly` de `src/common/utils/date.util.ts`.
3. **Modificar** `src/contracts/policies/contract-debt-evaluator.policy.ts` (+ actualizar/ampliar `src/contracts/tests/contract-debt-evaluator.policy.spec.ts`):
   - Reemplazar `new Date(inv.dueDate) <= nowDate` por comparación calendario `YYYY-MM-DD`: `dueDateStr <= todayStr` usando `normalizeDateOnly(inv.dueDate)` y `formatToISODateString(nowDate)`.

### Paso 2.2 — Cron, Sub-servicio Manual, Controlador y Verificación
4. **Modificar** `src/contracts/crons/contract-suspension.cron.ts` y `contract-suspension.cron.spec.ts`:
   - Reemplazar cálculo inline por llamadas al helper puro `contract-suspension.helper.ts`.
   - Preservar explícitamente el filtro `isInternalStaff: false` (introducido en Bloque 3) en la consulta de contratos `ACTIVE` de `processContractSuspensions()` para mantener exento al personal interno SIRCA.
   - En la consulta `Invoice`, comparar `dueDate: LessThanOrEqual(todayStr as unknown as Date)` donde `todayStr = now.toFormat('yyyy-MM-dd')`.
   - En `queryRunner.manager.update(Contract, contract.id, ...)`, incluir `suspendedAt: now.toJSDate()`.
   - Añadir test de regresión UTC-4 (`cutoffDay = 1` en día 1 del mes con `dueDate: new Date('2026-10-01T00:00:00.000Z')` o `'2026-10-01'`) y aserción de `suspendedAt`.
5. **Crear** `src/contracts/tests/contract-suspension.service.spec.ts` y luego `src/contracts/services/contract-suspension.service.ts` (≤ 120 líneas):
   - Método `@Transactional()` `suspendManual(contractId: string, reason?: string): Promise<Contract>` con bloqueo `pessimistic_write`, validación de estado `ACTIVE`, asignación de `status = SUSPENDED`, `suspendedAt = getCaracasNow().toJSDate()`, `inactivationReason`.
   - Registrar en `ContractsModule` y exponer método `suspend(contractId: string, dto?: SuspendContractDto)` en la fachada `ContractsService` (manteniendo `ContractsService` ≤ 260 líneas).
6. **Crear** `src/contracts/controllers/contract-suspension.controller.ts` (`@Controller('contracts')`, ≤ 60 líneas):
   - `@Patch(':id/suspend')` con `@RequirePermissions('update:contracts')` y `@Param('id', ParseUUIDPipe) id: string`, `@Body() dto?: SuspendContractDto`.
   - Registrar en `ContractsModule`.
7. **Modificar** `src/contracts/services/contract-lifecycle.service.ts` y `src/contracts/tests/contract-lifecycle.service.spec.ts`:
   - Sin agregar nuevas dependencias al constructor de `ContractLifecycleService`, en `update()` validar que si `rest.status === ContractStatus.SUSPENDED && contract.status !== ContractStatus.SUSPENDED`, el contrato esté en `ACTIVE`, asignando `contract.suspendedAt = getCaracasNow().toJSDate()` y `contract.inactivationReason = rest.inactivationReason || 'Suspendido manualmente por administración'`.
   - En `activate()`, `renew()` e `inactivate()`, limpiar `suspendedAt = null`.
   - Exponer `suspend(contractId, dto)` en la fachada `ContractsService` delegando en `ContractSuspensionService.suspendManual()`.
8. **Modificar** `src/contracts/interfaces/person-verification.interface.ts` y `src/contracts/services/contract-verification.service.ts`:
   - Propagar `suspendedAt: cp.contract.suspendedAt ?? null` / `contract.suspendedAt ?? null` en las 3 interfaces de verificación.
   - En `ContractQueryRepository.applySpecificFilters` (`src/contracts/repositories/contract-query.repository.ts`), añadir filtro opcional `if (query.contractType) { qb.andWhere('contract.contract_type = :contractType', { contractType: query.contractType }); }`.

### Verificación Fase 2
```powershell
npx vitest run src/contracts/tests/contract-suspension.helper.spec.ts src/contracts/tests/contract-debt-evaluator.policy.spec.ts src/contracts/crons/contract-suspension.cron.spec.ts src/contracts/tests/contract-suspension.service.spec.ts src/contracts/tests/contract-lifecycle.service.spec.ts
```

---

## Fase 3 — Contratos Corporativos y Carga Masiva Excel/CSV (TDD)

### Paso 3.1 — Reglas de Validación y Creación Corporativa
1. **Modificar** `src/contracts/tests/contract-validator.helper.spec.ts` y `src/contracts/helpers/contract-validator.helper.ts`:
   - Firma: `validateContractAffiliates(affiliates: AffiliatePersonDto[], contractType: ContractType = ContractType.INDIVIDUAL): void`.
   - Resolver `isCorporate = contractType === ContractType.CORPORATE || titular?.typeIdentityCard === TypeIdentityCard.J || titular?.typeIdentityCard === TypeIdentityCard.G`.
   - Cuando `isCorporate`:
     - Exigir que exista exactamente 1 `TITULAR` (o `isBillingOwner === true`) con `typeIdentityCard` `'J'` o `'G'`.
     - Exigir `legalRepresentative` no vacío (`Representante Legal` obligatorio).
     - Rechazar `planId` en el titular corporativo (`BadRequestException`).
     - Exigir al menos 1 afiliado con `role === PersonRole.AFILIADO`.
2. **Crear** `src/contracts/helpers/contract-affiliate-persistence.helper.ts` (≤ 180 líneas) y **modificar** `src/contracts/services/contract-creation.service.ts` (reduciéndolo de `341L` a `≤ 240L`) + `src/contracts/tests/contract-creation.service.spec.ts`:
   - Extraer la lógica de creación/actualización de `Person`, `ContractPerson`, `HealthDeclaration` y `AffiliationHistory` hacia `contract-affiliate-persistence.helper.ts` con asignación explícita de campos (cero `...dto` spread).
   - Determinar `resolvedContractType` (explícito `dto.contractType` o inferido `'CORPORATE'` si el titular tiene `typeIdentityCard` `'J'`/`'G'`).
   - Pasar `resolvedContractType` a `validateContractAffiliates(affiliates, resolvedContractType)`.
   - Persistir `contractType: resolvedContractType` en `contractRepo.create(...)` asignando propiedades explícitamente.
   - Cuando `role === PersonRole.TITULAR && resolvedContractType === ContractType.CORPORATE`: omitir persistencia de `HealthDeclaration` y `detectAndPersistExclusions`, y forzar `isBillingOwner = true`.

### Paso 3.2 — Parser Puro, Sub-servicio Importador y Controlador Segregado
3. **Crear** `src/contracts/tests/corporate-beneficiary-parser.helper.spec.ts` y `src/contracts/helpers/corporate-beneficiary-parser.helper.ts` (≤ 240 líneas):
   - Función `parseCorporateBeneficiaryBuffer(buffer: Buffer, fileName: string, mimeType: string, activePlans: Plan[], referenceDate: DateTime): BulkParseRawResult`.
   - Soporta `.xlsx` (vía `ExcelJS`) y `.csv` (parser RFC-4180 puro con soporte de delimitadores `,` / `;` y BOM UTF-8).
   - Límite duro de 500 filas de datos.
   - Normaliza cabeceras (sin tildes, minúsculas, trim), documentos (`V-12345678` → `V` + `12345678`), fechas (`YYYY-MM-DD`, `DD/MM/YYYY`, serial/`Date`), género (`M`/`F`), peso/talla (cm → m si > 10), parentesco (default `OTRO`), email opcional.
   - Valida por fila: campos requeridos, coincidencia de plan activo, rango de edad (`minAge`, `maxAge`, `minMonths`) contra `referenceDate`, y duplicados internos del archivo.
4. **Crear** `src/contracts/tests/corporate-beneficiary-import.service.spec.ts` y `src/contracts/services/corporate-beneficiary-import.service.ts` (≤ 200 líneas):
   - Inyecta `@InjectRepository(Plan)`, `@InjectRepository(Person)`, `@InjectRepository(ContractPerson)` (3 dependencias).
   - `generateBulkTemplateBuffer(): Promise<Buffer>`: genera `.xlsx` con hojas `Beneficiarios`, `Planes Disponibles` y `Instrucciones`.
   - `parseAndValidateBulkFile(file: Express.Multer.File): Promise<BulkBeneficiaryPreviewResponse>`: ejecuta helper puro, consulta `ContractPerson` en batch (`In(...)`) para detectar afiliaciones vigentes en contratos `ACTIVE`/`SUSPENDED` (agrega error por fila) y existencia en `persons` (agrega warning informativo).
5. **Crear** `src/contracts/controllers/corporate-contracts.controller.ts` (`@Controller('contracts')`, ≤ 100 líneas):
   - `GET corporate/beneficiaries/template` (`@RequirePermissions('create:contracts', 'update:contracts')`): retorna buffer `.xlsx` con `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` y `Content-Disposition: attachment; filename="plantilla-beneficiarios-corporativos.xlsx"`.
   - `POST corporate/beneficiaries/parse-bulk` (`@RequirePermissions('create:contracts', 'update:contracts')`, `FileInterceptor('file', ...)` con `fileFilter` `.xlsx`/`.csv` y máx 5MB): retorna `BulkBeneficiaryPreviewResponse`.
6. **Modificar** `src/contracts/contracts.module.ts`:
   - Agregar `Plan`, `Person` en `TypeOrmModule.forFeature([...])` (o reutilizar `PlansService`/`PersonsService` — usando `@InjectRepository(Plan)` y `@InjectRepository(Person)` si `TypeOrmModule.forFeature` los incluye, o mejor aún: `PlansModule` y `PersonsModule` ya están importados en `ContractsModule`!).
   - Registrar `CorporateContractsController` y `ContractSuspensionController` **ANTES** de `ContractsController` en `controllers: [...]` para garantizar precedencia de rutas estáticas sobre `@Get(':id')`.
   - Registrar `ContractSuspensionService` y `CorporateBeneficiaryImportService` en `providers: [...]`.

### Verificación Fase 3
```powershell
npx vitest run src/contracts/tests/contract-validator.helper.spec.ts src/contracts/tests/contract-creation.service.spec.ts src/contracts/tests/corporate-beneficiary-parser.helper.spec.ts src/contracts/tests/corporate-beneficiary-import.service.spec.ts
```

---

## Fase 4 — PDF Corporativo y Refactorización de `ContractPdfService`

1. **Crear** `src/contracts/tests/contract-pdf-data.helper.spec.ts` y `src/contracts/helpers/contract-pdf-data.helper.ts` (≤ 240 líneas):
   - Extraer de `ContractPdfService` las funciones puras de armado de datos (`buildTitularData`, `buildBeneficiariesList`, `buildEmptyRows`, `buildHealthQuestions`, `buildTitularRow`, `buildBeneficiariesSummary`, `buildContractedPlansList`, `buildAllMembers`, `resolveContractTemplateName`).
   - `resolveContractTemplateName(contract, titularCp)` retorna `'contract-corporate'` si `contract.contractType === ContractType.CORPORATE` o el titular es `'J'`/`'G'`, y `'contract-affiliation'` en caso contrario.
   - Incluir `contractType`, `cutoffDay: contract.cutoffDay ?? DEFAULT_CUTOFF_DAY` y `retentionPercentageFormatted` en `ContractPdfTemplateData` (`src/contracts/interfaces/contract-pdf-data.interface.ts`).
2. **Crear** `src/pdf/templates/contract-corporate.hbs`:
   - Diseño corporativo completo: Planilla Corporativa (Razón Social, RIF, Representante Legal, Dirección Fiscal, Día de Corte, Retención ISLR, Planes Contratados, Asesor, Declaración Jurada del Representante Legal, Origen/Destino de Fondos, Firma Representante + Sello Húmedo Empresa / Asesor SIRCA), Contrato Corporativo con cláusulas para Persona Jurídica y pagos según `cutoffDay` / ISLR, Anexo 1 (Nómina de Beneficiarios paginable sin filas vacías artificiales) y Anexo 2 (Documentos Consignados Corporativos).
3. **Modificar** `src/contracts/services/contract-pdf.service.ts` y `src/contracts/tests/contract-pdf.service.spec.ts`:
   - Delegar el armado de datos y selección de plantilla al helper puro, reduciendo `ContractPdfService` de `449L` a `< 180L`.
   - Verificar en `contract-pdf.service.spec.ts` que contratos `CORPORATE` invocan `pdfService.generatePdf('contract-corporate', ...)` y contratos `INDIVIDUAL` invocan `pdfService.generatePdf('contract-affiliation', ...)`.

### Verificación Fase 4
```powershell
npx vitest run src/contracts/tests/contract-pdf-data.helper.spec.ts src/contracts/tests/contract-pdf.service.spec.ts
```

---

## Fase 5 — Frontend (`sirca-front-app`)

1. **Modificar** `lib/types.ts`:
   - Agregar `ContractType = 'INDIVIDUAL' | 'CORPORATE'`.
   - Agregar `contractType?: ContractType` y `suspendedAt?: string | Date | null` en `Contract`, `BeneficiaryContractItem`, `OwnerContractItem` y `ContractVerificationResult['contract']`.
   - Agregar interfaces `BulkBeneficiaryRowResult` y `BulkBeneficiaryParseResponse`.
2. **Modificar** `hooks/useContract.ts`:
   - Actualizar `suspendContract = async (reason?: string) => { await api.patch(\`/contracts/\${id}/suspend\`, reason ? { reason } : {}); await fetchContract(); }`.
3. **Crear** `components/dashboard/payments/CorporateContractFields.tsx`:
   - Selector de **Tipo de Contrato** (`INDIVIDUAL` — *Individual / Familiar* vs `CORPORATE` — *Corporativo / Empresa*) + selector/input `cutoffDay` (1–31, default `5`).
4. **Crear** `components/dashboard/payments/BulkBeneficiaryImportPanel.tsx`:
   - Botón *"Descargar Plantilla Excel (.xlsx)"* (`api.getBlob('/contracts/corporate/beneficiaries/template')`).
   - Input/dropzone `.xlsx` / `.csv` que envía `FormData` a `POST /contracts/corporate/beneficiaries/parse-bulk`.
   - Tabla de vista previa con estado por fila (`VALID` / `ERROR`), lista de errores y advertencias, contador resumen y botón para incorporar todos los beneficiarios válidos (filtrando o alertando duplicados ya cargados en el formulario).
5. **Modificar** `components/dashboard/payments/ContractCreationForm.tsx`:
   - Integrar `CorporateContractFields` en Paso 1 y `BulkBeneficiaryImportPanel` en Paso 4.
   - Auto-detectar cambio a `CORPORATE` si en Paso 2 el usuario elige `Tipo Doc.` `'J'` o `'G'`, y sincronizar campos:
     - Etiquetas fiscales (`Razón Social *`, `R.I.F. *`, `Dirección Fiscal *`, `Representante Legal *` obligatorio).
     - Ocultar `birthDate`, `gender`, `planId`, `weight`, `height`, `occupation` y `isBillingOwner` del titular corporativo.
     - Saltar Paso 3 (Declaración de Salud) cuando `contractType === 'CORPORATE'`.
     - Enviar `contractType` y `cutoffDay` en `POST /contracts`, y ocultar `healthDeclarations` del titular corporativo.
6. **Modificar** `components/dashboard/contracts/ContractDetails.tsx`:
   - Mostrar badge *"Empresa / Corporativo"* cuando `contract.contractType === 'CORPORATE'`.
   - Mostrar fecha/hora de suspensión (`contract.suspendedAt`) en el banner de suspensión y permitir ingresar motivo opcional en el modal `showSuspendModal`.
7. **Modificar** `components/dashboard/contracts/ContractCardRow.tsx`:
   - Mostrar etiqueta compacta `Corporativo` (si aplica) y píldora `Suspendido: DD/MM/YYYY` cuando `contract.status === 'SUSPENDED' && contract.suspendedAt`.
8. **Modificar** `components/dashboard/verification/BeneficiaryVerificationManager.tsx`:
   - Mostrar fecha de suspensión (`suspendedAt`) en los banners de contrato suspendido de `PersonResultView` y `ContractResultView`.

### Verificación Fase 5
```powershell
pnpm exec tsc --noEmit
pnpm run lint
```

---

## Fase 6 — Auditoría Integral y Verificación End-to-End

1. Ejecutar en `c:\Users\User\Proyectos\sirca\sis-sirca`:
   ```powershell
   npm run audit:lines
   npm run check-types
   npm run test
   npm run build
   ```
2. Confirmar que **ningún archivo creado ni refactorizado** supera los límites de `AGENTS.md` (servicios ≤ 300L, controladores ≤ 250L, DTOs ≤ 150L, ≤ 5 dependencias en constructor de nuevos servicios, cero `any`, cero `...dto`, cero PHI en logs).
3. Ejecutar en `c:\Users\User\Proyectos\sirca\sirca-front-app`:
   ```powershell
   pnpm exec tsc --noEmit
   pnpm run lint
   pnpm run build
   ```
4. Verificar ejecución de migraciones en entorno local/dev antes de pasar a QA:
   ```powershell
   pnpm run migrations:run
   ```
