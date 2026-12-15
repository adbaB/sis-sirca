# Especificación de Diseño: Revisión Integral del Área de Citas y WhatsApp Flow v7.3 (Agendar + Reagendar)

**Fecha:** 2026-12-14  
**Módulos afectados:** `src/chatbot`, `src/eventualities`, `src/doctors`  
**Estándar Meta:** WhatsApp Flows JSON `7.3`, Data API `3.0`, Flow Message Version `3`

---

## 1. Objetivos y Alcance

1. Actualizar el flujo de citas médicas vía WhatsApp (`src/chatbot/flow/consultation-flow.json`) bajo **Meta Flow JSON v7.3** como un **único Flow inteligente** que gestiona tanto el **agendamiento** de nuevas consultas como el **reagendamiento** de citas activas (`EventualityStatus.SCHEDULED`).
2. Mantener los **3 botones** máximos permitidos por Meta en el mensaje inicial de `"Hola"` (`Ver planes 📋`, `Pagar mi Plan 💳`, `Citas Médicas 🩺` con ID `agendar_consulta`).
3. Garantizar notificaciones explícitas y legibles **dentro del Flow** para todos los bloqueos de elegibilidad:
   - Cédula no encontrada.
   - Contrato `SUSPENDED` (por mora) o `INACTIVE`.
   - Contrato `ACTIVE` en **carencia de reactivación de 7 días** (`Contract.reactivationEligibleAt > now`).
   - Afiliado sin cobertura positiva disponible (salvo `isInternalStaff`).
   - Bloqueo por reglas de recurrencia / *Fairness Engine* (`maxActiveFuture`, `monthlyCap`, `nextOpeningDate`).
4. Filtrar las **especialidades** estrictamente según los médicos activos cubiertos por el `Plan` del afiliado (`PlanService`, `ContractPersonExclusion` y `waitingPeriodDays`), exigir la selección de especialidad y luego la selección del **médico** de esa especialidad.
5. Reemplazar el `DatePicker` genérico por **`CalendarPicker` v7.3** con `min-date`, `max-date` (horizonte del *Fairness Engine* según `PriorityTier`) y `unavailable-dates` precalculadas (días en que el médico no labora, no tiene cupos o solo tiene cupos reservados bloqueados para la prioridad del afiliado).
6. Implementar **reagendamiento** por WhatsApp manteniendo **el mismo médico y especialidad**, aplicando el **Fairness Engine** (`excludeEventualityId`) y la regla de **antelación mínima de 24 horas** (`admissionDate - now >= 24h`) exclusivamente en el canal WhatsApp (Backoffice conserva flexibilidad operativa).

---

## 2. Arquitectura y Flujo de Pantallas (Flow JSON v7.3)

```mermaid
flowchart TD
    WA["Paciente escribe 'Hola'"] --> MENU["Menú 3 botones:\n1. Ver planes\n2. Pagar mi Plan\n3. Citas Médicas (agendar_consulta)"]
    MENU -->|agendar_consulta| S1["SCREEN_CONSULTATION_IDENTIFICATION\nTipo Doc + Cédula + Alerta If(has_error)"]

    S1 -->|data_exchange: fetch_consultation_affiliates| V1{"¿Cédula existe?\n¿Contrato ACTIVE?\n¿Fuera carencia 7d?\n¿Saldo > 0 o Staff?"}
    V1 -->|No| S1_ERR["Re-renderiza SCREEN_CONSULTATION_IDENTIFICATION\nhas_error=true + error_title + error_text"]
    V1 -->|Titular con >1 afiliado elegible| S2["SCREEN_CONSULTATION_BENEFICIARY\nSelección de afiliado del contrato"]
    V1 -->|1 afiliado CON cita SCHEDULED futura| S_MGT["SCREEN_CONSULTATION_MANAGE_EXISTING\nMuestra cita activa + política 24h"]
    V1 -->|1 afiliado SIN cita futura| S3["SCREEN_CONSULTATION_SPECIALTY\nSolo especialidades cubiertas por su Plan"]

    S2 -->|data_exchange: fetch_consultation_specialties| V2{"¿Afiliado tiene cita\nSCHEDULED futura?"}
    V2 -->|Sí| S_MGT
    V2 -->|No + Fairness bloqueado| S2_ERR["Re-renderiza SCREEN_CONSULTATION_BENEFICIARY\nhas_error=true + error_text"]
    V2 -->|No + Puede agendar| S3

    S_MGT -->|< 24h: Footer deshabilitado| S_LOCK["Aviso claro: faltan < 24h,\nno se puede reagendar por WhatsApp"]
    S_MGT -->|>= 24h: fetch_consultation_dates mode=reschedule| S5

    S3 -->|data_exchange: fetch_consultation_doctors| S4["SCREEN_CONSULTATION_DOCTOR\nMédicos activos de esa especialidad\ncubiertos por el plan"]
    S4 -->|data_exchange: fetch_consultation_dates mode=book| S5["SCREEN_CONSULTATION_DATE\nCalendarPicker v7.3\nmin-date / max-date / unavailable-dates"]
    S5 -->|data_exchange: fetch_consultation_slots| S6["SCREEN_CONSULTATION_SLOT_CONFIRM (terminal)\nRadioButtonsGroup solo horarios elegibles\n+ Notas opcionales + Confirmar"]

    S6 -->|complete nfm_reply| COMP{"flow_mode?"}
    COMP -->|book| BOOK["EventualityConsultationService.scheduleConsultation\n(WHATSAPP + Fairness lock)"]
    COMP -->|reschedule| RESCH["EventualityConsultationLifecycleService.rescheduleConsultation\n(WHATSAPP + 24h + Fairness lock + anti-IDOR)"]
```

---

## 3. Descomposición de Componentes

### 3.1. `src/doctors`
- `DoctorScheduleService.getDoctorAvailability(doctorId, startDate?, endDate?, excludeEventualityId?)`: permite excluir la eventualidad actual al calcular cupos diarios/semanales/mensuales durante un reagendamiento.

### 3.2. `src/eventualities`
- **`helpers/consultation-reschedule.helper.ts`**: función pura `evaluateRescheduleWindow(scheduledAt, now, minHoursBefore = 24)` con unión discriminada `RescheduleWindowEvaluation` en zona `America/Caracas`.
- **`services/consultation-fairness.service.ts`**: parámetro opcional `excludeEventualityId` en `getFairnessStatus`, `getEligibleAvailability` y `acquireLockAndEvaluate` para que la propia cita reprogramada no bloquee `maxActiveFuture` ni duplique `monthlyCount`, manteniendo intacto el `PriorityTier` (consultas previas en 90d), el horizonte y el bloque reservado de 48h.
- **`services/eventuality-consultation-lifecycle.service.ts`**: extensión retrocompatible `rescheduleConsultation(id, dto, userId?, options?: RescheduleConsultationOptions)` que valida propiedad (`expectedContractPersonId`), ventana mínima (`minHoursBefore: 24`) y Fairness lock (`enforceFairness: true`) únicamente cuando se pasan opciones de canal.

### 3.3. `src/chatbot`
- **`flow/consultation-flow.json`**: Flow JSON `7.3` con 7 pantallas declaradas y `data` explícito para cada expresión `${data.*}` (cumplimiento estricto del validador de Meta).
- **`helpers/consultation-flow.helper.ts`**: helpers puros `isContractInReactivationGrace`, `buildCoveredSpecialtyOptions`, `extractUnavailableDates`, `buildIdentificationErrorResponse` y validación de acciones `DATA_EXCHANGE`.
- **`services/consultation-eligibility-resolver.service.ts`**: sub-servicio especializado (≤ 4 dependencias) que centraliza la consulta de citas futuras activas, el filtrado de médicos/especialidades por cobertura del plan y la resolución de la siguiente pantalla del afiliado.
- **Handlers `DATA_EXCHANGE`**:
  - `FetchConsultationAffiliatesHandler` (`fetch_consultation_affiliates`)
  - `FetchConsultationSpecialtiesHandler` (`fetch_consultation_specialties`)
  - `FetchConsultationDoctorsHandler` (`fetch_consultation_doctors`)
  - `FetchConsultationDatesHandler` (`fetch_consultation_dates`)
  - `FetchConsultationSlotsHandler` (`fetch_consultation_slots`)
- **`services/chatbot-consultation.service.ts`**: inicialización de Flow con estado de error limpio (`has_error: false`) y bifurcación en `completeConsultationFromFlow` entre `book` y `reschedule`.

---

## 4. Manejo de Errores y Seguridad (Cero-PHI)

- Ningún log registra cédulas, nombres junto a información clínica, diagnósticos ni notas médicas; se registran únicamente identificadores internos (`eventualityId`, `contractPersonId`, `doctorId`).
- En reagendamiento vía WhatsApp, `expectedContractPersonId` previene manipulación del payload (IDOR) y la revalidación transaccional (`@Transactional()` + `pg_advisory_xact_lock`) garantiza consistencia ante concurrencia.
- Toda pantalla de error dentro del Flow reenvía exclusivamente claves declaradas en el esquema `data` de dicha pantalla.

---

## 5. Estrategia de Pruebas (TDD + Verificación)

1. Tests unitarios puros para `evaluateRescheduleWindow` y helpers de `consultation-flow.helper.ts`.
2. Tests unitarios para `DoctorScheduleService` (`excludeEventualityId`), `ConsultationFairnessService` (`excludeEventualityId`) y `EventualityConsultationLifecycleService` (WhatsApp 24h + Fairness + anti-IDOR vs Backoffice intacto).
3. Tests unitarios para `ConsultationEligibilityResolverService`, los 5 handlers `DATA_EXCHANGE`, `MetaFlowService` y `ChatbotConsultationService`.
4. Test estructural de esquema sobre `src/chatbot/flow/consultation-flow.json` (versión `7.3`, integridad de `routing_model` y declaración de todas las variables `${data.*}`).
5. Verificación integral: `npm run check-types`, `npm run test`, `npm run build` y `npm run audit:lines`.
