# Diseño: Pestaña "Eventualidades y Coberturas" en Detalle de Contrato

**Fecha:** 2026-12-08  
**Alcance:** Backend (`sis-sirca` — módulo `eventualities`) y Frontend (`sirca-front-app` — módulo `contracts`)

---

## 1. Objetivo y Decisiones de UX

Separar el detalle de contrato (`/dashboard/contratos/[id]`) en **dos pestañas principales** sincronizadas por query param (`?tab=contabilidad` | `?tab=eventualidades`):

1. **`Contabilidad y Contrato`** (pestaña por defecto): preserva la gestión administrativa, afiliados/beneficiarios, facturación, pagos, anticipos y documentos adjuntos sin cargar datos de eventualidades.
2. **`Eventualidades y Coberturas`** (carga perezosa *lazy*): visible para roles con permisos `read:eventualities`, `read:reports` o `audit:medical`. Permite:
   - Consultar los KPIs consolidados de cobertura y siniestralidad del contrato.
   - Ver la **cobertura individual** por afiliado (`initialCoverage`, `consumedCoverage`, `reservedCoverage`, `remainingCoverage`) con respaldo proyectado del plan cuando aún no exista un `ContractCoveragePeriod` materializado.
   - Evaluar la **recurrencia de cada afiliado** mediante un **medidor de temperatura compuesto y transparente** (`0–100` puntos, niveles `COLD`, `WARM`, `HOT`, `CRITICAL`) con desglose de factores y razones explicativas.
   - Explorar en vista **Master-Detail** (`xl:grid-cols-12` en escritorio y `Drawer` en `< xl`) las eventualidades paginadas por afiliado, con selector de período de cobertura, filtros por estado/tipo/búsqueda, enlace al detalle de la eventualidad y exportación de Estado de Cuenta.

---

## 2. Arquitectura (Sin Dependencias Circulares)

`EventualitiesModule` ya importa `ContractsModule`. Para mantener un grafo acíclico de módulos y cumplir `AGENTS.md`, los nuevos endpoints viven en `src/eventualities/` bajo el prefijo `@Controller('eventualities')`:

```mermaid
flowchart LR
  subgraph Frontend["sirca-front-app (Next.js)"]
    CD["ContractDetails.tsx"]
    TABS["ContractDetailsTabs.tsx"]
    TAB2["ContractEventualitiesTab.tsx"]
    HOOK["useContractEventualities.ts (Lazy)"]
    CD --> TABS
    CD --> TAB2
    TAB2 --> HOOK
  end

  subgraph Backend["sis-sirca (EventualitiesModule)"]
    CTRL["EventualityContractController"]
    SVC["EventualityContractOverviewService"]
    HLP["affiliate-recurrence-temperature.helper.ts"]
    DB[("PostgreSQL")]
    CTRL --> SVC
    SVC --> HLP
    SVC --> DB
  end

  HOOK -- "GET /eventualities/contracts/:contractId/overview" --> CTRL
  HOOK -- "GET /eventualities/contracts/:contractId/affiliates/:contractPersonId" --> CTRL
```

---

## 3. Contratos HTTP y Privacidad Cero-PHI

### 3.1 `GET /eventualities/contracts/:contractId/overview`
- **Permisos:** `@RequirePermissions('read:eventualities', 'read:reports', 'audit:medical')`
- **Validación:** `@Param('contractId', ParseUUIDPipe)`
- **Consultas SQL:** 3 consultas indexadas (contrato + afiliados activos, períodos de cobertura del contrato, y agregación única en `eventualities` agrupada por `contract_person_id` y `coverage_period_id`). Cero queries N+1.
- **Efectos secundarios:** Ninguno (solo lectura; si un afiliado carece de período materializado, se calcula un snapshot proyectado `isProjected: true` usando el monto de cobertura del plan vigente).

### 3.2 `GET /eventualities/contracts/:contractId/affiliates/:contractPersonId`
- **Permisos:** `@RequirePermissions('read:eventualities', 'read:reports', 'audit:medical')`
- **Validación:** `ParseUUIDPipe` en ambos UUID + `FindContractAffiliateEventualitiesDto` (extiende `PaginationQueryDto` con `coveragePeriodId`, `type`, `status`, `scope`, `search`).
- **Cero-PHI:** Devuelve únicamente identificadores, correlativo (`claimNumber`), tipo, estado, clínica, fechas, montos financieros, servicio médico y nombre del médico (`firstName` + `lastName`). Nunca expone diagnósticos CIE-10, notas clínicas ni reportes médicos. Los logs registran únicamente `contractId` y `contractPersonId`.

---

## 4. Fórmula del Medidor de Temperatura Compuesto

Excluye eventualidades `CANCELLED` y `REJECTED`:

1. **Frecuencia últimos 90 días (Caracas)** — máx. **45 pts**: `0 → 0`, `1 → 10`, `2 → 22`, `3 → 34`, `4+ → 45`.
2. **Frecuencia en el período activo** — máx. **25 pts**: `0 → 0`, `1–2 → 5`, `3–4 → 12`, `5–6 → 19`, `7+ → 25`.
3. **Uso de cobertura `(consumed + reserved) / initialCoverage`** — máx. **30 pts**: `<20% → 0`, `20–44% → 8`, `45–69% → 16`, `70–84% → 24`, `>=85% → 30`.

- **Niveles:** `COLD` (`0–24`, Bajo), `WARM` (`25–49`, Moderado), `HOT` (`50–74`, Recurrente), `CRITICAL` (`75–100`, Crítico).
- **Regla de salvaguarda:** si `utilizationPct >= 90` y `totalValidEventualities >= 1`, se clasifica como `CRITICAL` con puntaje mínimo `75`.

---

## 5. Estrategia de Verificación

- **Backend:** Vitest unitario (`affiliate-recurrence-temperature.helper.spec.ts` y `eventuality-contract-overview.service.spec.ts`), `npm run audit:lines`, `npm run check-types`, `npm run test`, `npm run build`.
- **Frontend:** `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm build`.
