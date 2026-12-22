export interface VitalSignsMeasurementsInput {
  readonly systolicBp?: number | null;
  readonly diastolicBp?: number | null;
  readonly heartRate?: number | null;
  readonly respiratoryRate?: number | null;
  readonly temperatureC?: number | null;
  readonly oxygenSaturation?: number | null;
  readonly weightKg?: number | null;
  readonly heightCm?: number | null;
  readonly bloodGlucose?: number | null;
}

/**
 * Calcula el Índice de Masa Corporal (IMC) redondeado a 1 decimal.
 * Retorna `null` si falta peso o talla o si alguno es `<= 0`.
 */
export function calculateBmi(weightKg?: number | null, heightCm?: number | null): number | null {
  if (weightKg == null || heightCm == null || weightKg <= 0 || heightCm <= 0) {
    return null;
  }
  const heightMeters = heightCm / 100;
  const rawBmi = weightKg / (heightMeters * heightMeters);
  return Math.round(rawBmi * 10) / 10;
}

/**
 * Verifica que el registro incluya al menos un valor numérico de signos vitales.
 */
export function hasAnyVitalSign(input: VitalSignsMeasurementsInput): boolean {
  const values: ReadonlyArray<number | null | undefined> = [
    input.systolicBp,
    input.diastolicBp,
    input.heartRate,
    input.respiratoryRate,
    input.temperatureC,
    input.oxygenSaturation,
    input.weightKg,
    input.heightCm,
    input.bloodGlucose,
  ];
  return values.some((value) => value !== null && value !== undefined);
}
