# Plan de Implementación: Sistema Integral de Logs de Auditoría

- **Fecha:** 2026-12-15
- **Spec:** [`2026-12-15-audit-logs-design.md`](../specs/2026-12-15-audit-logs-design.md)
- **Repositorios:** `sis-sirca` (backend) y `sirca-front-app` (frontend)
- **Gobernanza (`AGENTS.md`):** Ningún archivo nuevo/editado > 250L; constructores <= 5 deps; cero `any`, cero `...dto`, cero `@Inject(REQUEST)`, cero `@nestjs/swagger`, cero PHI en logs.

## Fases de Ejecución

1. **Fase 1 — Base de Datos y Entidad (`sis-sirca`)**:
   - `src/audit-logs/interfaces/audit-log.interface.ts`
   - `src/audit-logs/entities/audit-log.entity.ts`
   - `src/database/migrations/1794900000000-CreateAuditLogsTableAndPermission.ts`
2. **Fase 2 — Helpers Puros Cero-PHI + Contexto ALS (`sis-sirca`, TDD)**:
   - `src/common/context/request-context.ts` (`setAuditMetadata` / `getAuditMetadata`)
   - `src/audit-logs/helpers/audit-sanitizer.helper.ts` + `.spec.ts`
   - `src/audit-logs/helpers/audit-client-info.helper.ts` + `.spec.ts`
   - `src/audit-logs/helpers/audit-summary.helper.ts` + `.spec.ts`
3. **Fase 3 — Catálogo Semántico de los 42 Controladores + Test Guardián (`sis-sirca`)**:
   - `src/audit-logs/decorators/audit-action.decorator.ts`
   - `src/audit-logs/catalog/audit-catalog.types.ts`
   - `src/audit-logs/catalog/auth-rbac.audit-catalog.ts`
   - `src/audit-logs/catalog/contracts-commercial.audit-catalog.ts`
   - `src/audit-logs/catalog/billing-settings.audit-catalog.ts`
   - `src/audit-logs/catalog/clinical-inventory.audit-catalog.ts`
   - `src/audit-logs/catalog/reports-system.audit-catalog.ts`
   - `src/audit-logs/catalog/audit-catalog.registry.ts`
   - `src/audit-logs/catalog/audit-catalog-coverage.spec.ts`
4. **Fase 4 — Motor Asíncrono, Interceptor, Crons/Chatbot y API (`sis-sirca`)**:
   - `src/audit-logs/services/audit-actor-resolver.service.ts` + `.spec.ts`
   - `src/audit-logs/services/audit-writer.service.ts` + `.spec.ts`
   - `src/audit-logs/interceptors/audit-log.interceptor.ts` + `.spec.ts`
   - `src/audit-logs/listeners/audit-event.listener.ts`
   - `src/audit-logs/listeners/chatbot-payment-audit.listener.ts`
   - Integración de eventos en Crons de contratos (`contract-suspension`, `contract-reactivation`, `contract-inactivation`)
   - `src/audit-logs/dto/find-audit-logs.dto.ts` y `get-audit-logs-summary.dto.ts`
   - `src/audit-logs/services/audit-logs-query.service.ts` + `.spec.ts`
   - `src/audit-logs/controllers/audit-logs.controller.ts`
   - `src/audit-logs/audit-logs.module.ts` y `src/app.module.ts`
5. **Fase 5 — Frontend `/dashboard/auditoria` y Proxy Auth (`sirca-front-app`)**:
   - `app/api/auth/login/route.ts` y `app/api/auth/logout/route.ts`
   - `next.config.ts`, `components/dashboard/Sidebar.tsx`, `components/dashboard/Header.tsx`
   - `hooks/useAuditLogs.ts`
   - `app/dashboard/auditoria/page.tsx` y `components/dashboard/audit-logs/*`
6. **Fase 6 — Verificación**:
   - Backend: `node script/audit-code-quality.cjs`, `pnpm run check-types`, `pnpm test`, `pnpm run build` (y `pnpm run migrations:run` si hay DB local).
   - Frontend: `pnpm exec tsc --noEmit`, `pnpm run lint`, `pnpm run build`.
