# Especificación de Diseño: Signos Vitales APS en Enfermería

**Fecha:** 2026-12-22  
**Estado:** Pendiente de aprobación  
**Repositorios:** `sis-sirca` (Backend NestJS) y `sirca-front-app` (Frontend Next.js)

---

## 1. Objetivo

Permitir que el personal de enfermería registre y consulte múltiples tomas cronológicas de **signos vitales** para los pacientes de **APS** (tanto los que están en cola `DOCTOR_QUEUE` como los ya asignados a un médico específico en atención activa, **excluyendo citas agendadas `SCHEDULED` / `CONSULTATION`**) desde `/dashboard/enfermeria`, y mostrar la última toma junto con acceso al historial (en modo lectura) en la pantalla de atención del médico (`/dashboard/medico/atencion/[id]`).

---

## 2. Arquitectura y Flujo de Datos

```mermaid
flowchart LR
    A["Admisión APS\n(Eventuality: APS / DOCTOR_QUEUE)"] --> B["Cola de Enfermería\n/dashboard/enfermeria\nTab: Signos Vitales APS"]
    B -->|"POST /nursing/vital-signs"| C["NursingVitalSignsController"]
    C --> D["NursingVitalSignsService"]
    D --> E["vital-signs.helper.ts\n(Cálculo IMC puro)"]
    D --> F[("PostgreSQL\neventuality_vital_signs")]
    G["Atención Médica\n/dashboard/medico/atencion/[id]"] -->|"GET /nursing/vital-signs/eventuality/:id"| C
```

---

## 3. Diseño Backend (`sis-sirca`)

### 3.1 Entidad y Migración PostgreSQL

- **Entidad:** `src/nursing/entities/eventuality-vital-signs.entity.ts`
- **Tabla:** `eventuality_vital_signs`
- **Migración:** `src/database/migrations/<timestamp>-create-eventuality-vital-signs.ts`
- **Columnas:**
  - `id` (`UUID`, PK)
  - `eventuality_id` (`UUID`, FK -> `eventualities.id`, `@Index('IDX_eventuality_vital_signs_eventuality_id')`)
  - `recorded_by_id` (`UUID`, FK -> `users.id`, `@Index('IDX_eventuality_vital_signs_recorded_by_id')`)
  - `systolic_bp` (`SMALLINT`, nullable, `CHECK (systolic_bp IS NULL OR (systolic_bp >= 40 AND systolic_bp <= 300))`)
  - `diastolic_bp` (`SMALLINT`, nullable, `CHECK (diastolic_bp IS NULL OR (diastolic_bp >= 20 AND diastolic_bp <= 200))`)
  - `heart_rate` (`SMALLINT`, nullable, `CHECK (heart_rate IS NULL OR (heart_rate >= 20 AND heart_rate <= 250))`)
  - `respiratory_rate` (`SMALLINT`, nullable, `CHECK (respiratory_rate IS NULL OR (respiratory_rate >= 4 AND respiratory_rate <= 80))`)
  - `temperature_c` (`NUMERIC(4, 1)`, nullable, con `decimalTransformer`)
  - `oxygen_saturation` (`SMALLINT`, nullable, `CHECK (oxygen_saturation IS NULL OR (oxygen_saturation >= 50 AND oxygen_saturation <= 100))`)
  - `weight_kg` (`NUMERIC(5, 2)`, nullable, con `decimalTransformer`)
  - `height_cm` (`NUMERIC(5, 1)`, nullable, con `decimalTransformer`)
  - `bmi` (`NUMERIC(4, 1)`, nullable, calculado en servidor con helper puro)
  - `blood_glucose` (`SMALLINT`, nullable, mg/dL)
  - `notes` (`TEXT`, nullable)
  - `recorded_at` (`TIMESTAMPTZ`, default `now()`)
  - `created_at` (`TIMESTAMPTZ`)
  - `updated_at` (`TIMESTAMPTZ`)

### 3.2 Helper Puro (`src/nursing/helpers/vital-signs.helper.ts`)

- `calculateBmi(weightKg?: number | null, heightCm?: number | null): number | null`
  - Retorna `null` si falta peso, talla o `heightCm <= 0`.
  - Calcula `weightKg / (heightM * heightM)` redondeado a 1 decimal.
- Pruebas unitarias puras en `src/nursing/helpers/vital-signs.helper.spec.ts`.

### 3.3 DTOs (`src/nursing/dto/`)

- `create-vital-signs.dto.ts` (clase con `class-validator`, `class-transformer` y `@ApiProperty`):
  - `eventualityId`: `@IsUUID()`
  - Campos opcionales numéricos con rangos clínicos válidos (`systolicBp`, `diastolicBp`, `heartRate`, `respiratoryRate`, `temperatureC`, `oxygenSaturation`, `weightKg`, `heightCm`, `bloodGlucose`) y `notes` (`@Transform` trim).
  - Validación de negocio en servicio: al menos un signo vital debe estar presente en el registro.

### 3.4 Servicio (`src/nursing/services/nursing-vital-signs.service.ts`)

- Inyecciones (≤ 3): `Repository<EventualityVitalSigns>`, `Repository<Eventuality>`, `Repository<User>` (si se requiere validar usuario).
- Métodos:
  - `getApsQueue()`: lista eventualidades de tipo `APS` que estén en `DOCTOR_QUEUE` o asignadas a un médico específico en proceso (`assignedDoctorId IS NOT NULL` y estado `CLINIC_PROCESS` / `DOCTOR_QUEUE`), **excluyendo citas (`SCHEDULED` y tipos `CONSULTATION`)**. Ordenadas por llegada, incluyendo el médico asignado (si aplica), si ya tienen tomas de signos vitales y la última toma.
  - `findByEventuality(eventualityId: string)`: retorna historial cronológico descendente (`recorded_at DESC`) con nombre del profesional que registró.
  - `create(dto: CreateVitalSignsDto, recordedByUserId: string)`: valida existencia de la eventualidad y que exista al menos un signo vital, calcula `bmi` con `calculateBmi()`, persiste con asignación explícita (sin `...dto`) y retorna el registro creado.

### 3.5 Controlador (`src/nursing/controllers/nursing-vital-signs.controller.ts`)

- Prefijo: `@Controller('nursing/vital-signs')`
- Endpoints:
  - `GET /nursing/vital-signs/aps-queue` (`@RequirePermissions('read:nursing', 'apply:treatments')`)
  - `GET /nursing/vital-signs/eventuality/:eventualityId` (`@RequirePermissions('read:nursing', 'apply:treatments', 'attend:aps', 'attend:consultations', 'read:eventualities')`) con `ParseUUIDPipe`
  - `POST /nursing/vital-signs` (`@RequirePermissions('read:nursing', 'apply:treatments')`)

### 3.6 Manejo de Errores y Privacidad

- Usar `EntityNotFoundException` cuando no exista la eventualidad.
- Usar `InvalidDomainOperationException` cuando el payload no incluya ningún signo vital.
- No registrar valores clínicos ni notas en logs (solo `eventualityId` y `vitalSignsId`).

---

## 4. Diseño Frontend (`sirca-front-app`)

### 4.1 Tipos y Servicio API

- Actualizar/crear `lib/services/nursing-vital-signs.service.ts` con:
  - `getApsQueue()`
  - `getByEventuality(eventualityId: string)`
  - `createVitalSigns(payload)`

### 4.2 Vista de Enfermería (`/dashboard/enfermeria`)

- En `NursingDashboardManager`, agregar una pestaña **"Signos Vitales (APS)"** junto a las órdenes de tratamiento.
- Componente `components/dashboard/nursing/ApsVitalSignsQueue.tsx`:
  - Tabla/tarjetas de pacientes APS en `DOCTOR_QUEUE` y asignados a un médico específico (excluyendo citas).
  - Muestra el médico asignado (o badge "En espera") y el estado de signos vitales ("Sin registro" o "Última toma: HH:mm").
  - Botón **"Registrar Signos"** / **"Nueva Toma"** que abre un modal (`VitalSignsModal.tsx`).
- Componente `components/dashboard/nursing/VitalSignsModal.tsx`:
  - Formulario con PA sistólica/diastólica, FC, FR, Temp °C, SpO2 %, Peso kg, Talla cm (muestra IMC en tiempo real), Glicemia opcional y Observaciones.
  - Sección inferior con el **historial cronológico** de tomas previas de esa eventualidad.

### 4.3 Vista del Médico (`/dashboard/medico/atencion/[id]`)

- Componente de solo lectura `components/dashboard/medical/VitalSignsSummaryCard.tsx`:
  - Muestra la **última toma** de signos vitales en formato compacto.
  - Botón desplegable/modal para ver el **historial completo** de tomas de enfermería.

---

## 5. Estrategia de Pruebas y Verificación

- Backend:
  - `src/nursing/helpers/vital-signs.helper.spec.ts` (IMC válido, nulo, talla cero, redondeo).
  - `src/nursing/services/nursing-vital-signs.service.spec.ts` (creación exitosa, error sin eventualidad, error sin signos vitales, historial).
  - Ejecutar `npm run audit:lines`, `npm run check-types`, `npm run test` y `npm run build`.
- Frontend:
  - Verificación de tipos y build (`npm run build` / `tsc --noEmit`).
