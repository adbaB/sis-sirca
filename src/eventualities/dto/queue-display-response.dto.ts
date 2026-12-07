/**
 * Etapa del paciente en la cola APS para la pantalla TV (Cero PHI).
 */
export type QueueDisplayStage = 'WAITING' | 'CALLED_IN_CONSULTATION';

/**
 * Elemento individual visible en pantalla TV de sala de espera.
 * Estricto Cero-PHI: sin cédula, contrato, diagnóstico, notas ni teléfono.
 */
export class QueueDisplayItemDto {
  /** ID de la eventualidad */
  readonly id: string;

  /** Número de turno diario (ej. A-001) */
  readonly queueNumber: string;

  /** Nombre corto enmascarado (ej. María G.) */
  readonly patientShortName: string;

  /** Etapa operativa actual */
  readonly stage: QueueDisplayStage;

  /** Nombre corto del médico tratante asignado */
  readonly doctorDisplayName: string | null;

  /** Consultorio o sede de atención */
  readonly roomName: string | null;

  /** Timestamp ISO en que el médico llamó al paciente */
  readonly calledAt: string | null;

  /** Timestamp ISO de ingreso a la cola */
  readonly admissionDate: string | null;
}

/**
 * Estadísticas resumidas del día para la pantalla TV.
 */
export class QueueDisplayStatsDto {
  /** Cantidad de pacientes esperando ser llamados */
  readonly waitingCount: number;

  /** Cantidad de pacientes actualmente llamados / en consulta */
  readonly inConsultationCount: number;

  /** Cantidad de pacientes APS atendidos en el día */
  readonly attendedTodayCount: number;
}

/**
 * Snapshot completo Cero-PHI emitido por GET /eventualities/queue-display y SSE stream.
 */
export class QueueDisplaySnapshotDto {
  /** Hora del servidor en formato ISO 8601 */
  readonly serverTime: string;

  /** Pacientes actualmente llamados o en consulta (máx. 6 visibles) */
  readonly currentCalled: readonly QueueDisplayItemDto[];

  /** Próximos pacientes en turno (máx. 3 visibles) */
  readonly nextUp: readonly QueueDisplayItemDto[];

  /** Resto de pacientes en espera (posición 4 en adelante, máx. 12 visibles) */
  readonly waitingQueue: readonly QueueDisplayItemDto[];

  /** Total de pacientes actualmente en espera */
  readonly totalWaiting: number;

  /** Contadores resumidos de la jornada */
  readonly stats: QueueDisplayStatsDto;
}
