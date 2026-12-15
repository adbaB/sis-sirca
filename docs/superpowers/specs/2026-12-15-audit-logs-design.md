# Diseño: Sistema Integral de Auditoría (`audit_logs`) y Vista Frontend

**Fecha:** 2026-12-15  
**Alcance:** Backend (`sis-sirca` — módulo `audit-logs`, migración PostgreSQL, interceptor global, catálogo semántico y eventos de sistema/chatbot) y Frontend (`sirca-front-app` — `/dashboard/auditoria`, reenvío de IP/User-Agent y logout al backend).

---

## 1. Objetivos y Principios de Arquitectura

1. **Cobertura Total Verificada**: Registrar el 100% de las mutaciones HTTP (`POST`, `PUT`, `PATCH`, `DELETE`), inicios/cierres de sesión (incluidos intentos fallidos de `login`), descargas de reportes/PDFs, ejecuciones automáticas de Crons críticos y pagos reportados vía Chatbot WhatsApp.
2. **Cero Bloat en Controladores Existentes**: Mediante un `AuditLogInterceptor` global combinado con un catálogo semántico tipado por controlador (`defineControllerCatalog`), no es necesario editar ni inflar los 42 controladores actuales ni inyectar dependencias en servicios de negocio (cumpliendo los límites de `AGENTS.md`).
3. **Cero Impacto en Latencia y Transacciones**: La persistencia se ejecuta de forma asíncrona (`setImmediate`) usando `DataSource` directamente fuera del `QueryRunner` del request HTTP, evitando bloqueos en el flujo principal o errores tras `queryRunner.release()`.
4. **Privacidad Cero-PHI (`AGENTS.md` §4)**: Los logs almacenan únicamente identificadores internos, códigos de negocio (`CON-...`, `SIN-...`, `Ref. ...`), montos y metadatos sanitizados. Se prohíbe explícitamente almacenar contraseñas, tokens, firmas en base64, diagnósticos CIE-10, hallazgos clínicos o declaraciones de salud.

---

## 2. Diagrama de Arquitectura

```mermaid
flowchart LR
  subgraph Client["sirca-front-app (Next.js)"]
    UI["/dashboard/auditoria"]
    LoginRoute["/api/auth/login & logout\n(X-Forwarded-For + User-Agent)"]
  end

  subgraph NestJS["sis-sirca (NestJS)"]
    Ctx["ContextInterceptor (ALS)"]
    AuditInt["AuditLogInterceptor"]
    Catalog["AuditCatalogRegistry\n(42 Controladores + @AuditAction)"]
    Sanitizer["AuditSanitizerHelper (Cero-PHI)"]
    Actor["AuditActorResolverService\n(Cache 5m TTL)"]
    Writer["AuditWriterService\n(setImmediate Async)"]
    Crons["Contract Crons / Chatbot Listener"]
    QueryCtrl["AuditLogsController\nGET /audit-logs"]
  end

  DB[("PostgreSQL\naudit_logs + 7 Índices")]

  LoginRoute --> Ctx
  Ctx --> AuditInt
  AuditInt --> Catalog
  AuditInt --> Sanitizer
  AuditInt --> Writer
  Crons --> Writer
  Writer --> Actor
  Writer --> DB
  UI --> QueryCtrl
  QueryCtrl --> DB
```

---

## 3. Esquema PostgreSQL e Índices (`audit_logs`)

Tabla *append-only* con `TIMESTAMPTZ` y snapshot desnormalizado del actor (`actor_user_id`, `actor_email`, `actor_display_name`, `actor_role`, `actor_type`) para evitar `JOIN`s al paginar y preservar el histórico si cambia el rol del usuario.

### Índices de Rendimiento
1. `IDX_audit_logs_created_at_id_desc` (`("created_at" DESC, "id" DESC)`): paginación determinista ultra-rápida por fecha.
2. `IDX_audit_logs_created_at_brin` (`USING BRIN ("created_at")`): escaneo compacto de rangos históricos en tablas *append-only*.
3. `IDX_audit_logs_module_created_at` (`("module", "created_at" DESC)`): filtro por módulo + fecha.
4. `IDX_audit_logs_actor_user_id` (`("actor_user_id", "created_at" DESC)`): filtro por usuario + fecha.
5. `IDX_audit_logs_status_created_at` (`("status", "created_at" DESC)`): filtro por estado (`SUCCESS`/`FAILURE`) + fecha.
6. `IDX_audit_logs_entity_lookup` (`("entity_type", "entity_id", "created_at" DESC) WHERE "entity_id" IS NOT NULL`): trazabilidad por entidad.
7. `IDX_audit_logs_entity_code_lower` (`(LOWER("entity_code")) WHERE "entity_code" IS NOT NULL`): búsqueda directa por código (`CON-...`, `SIN-...`, referencia).

---

## 4. Contratos HTTP (`GET /audit-logs`)

Protegidos con `@RequirePermissions('read:audit-logs')` (sembrado y asignado al rol `admin` en migración):
- `GET /audit-logs`: listado paginado (`page`, `limit <= 100`, `from`, `to`, `module`, `action`, `status`, `actorType`, `actorUserId`, `entityType`, `entityId`, `search`).
- `GET /audit-logs/summary`: agregación de KPIs en el rango `[from, to]` (`totalEvents`, `loginSuccessCount`, `loginFailedCount`, `failedOperationsCount`, `uniqueActorsCount`, `byModule`).
- `GET /audit-logs/actors`: lista de usuarios para el selector de filtros.
- `GET /audit-logs/:id`: detalle completo de un evento (`ParseUUIDPipe`).

---

## 5. Vista Frontend (`/dashboard/auditoria`)

- Acceso desde `Sidebar.tsx` (`Administración -> Auditoría`) protegido por `PagePermissionGuard` (`read:audit-logs`).
- KPIs de resumen, barra de filtros rápidos de fecha (*Hoy*, *Últimos 7 días* por defecto, *Últimos 30 días*, *Este mes*, *Todo*), tabla responsiva con hora exacta en `America/Caracas`, badge del actor/rol, estado HTTP y modal de detalle con `MetadataVisor`.
