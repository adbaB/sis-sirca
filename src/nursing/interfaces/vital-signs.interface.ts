export interface VitalSignsRecordView {
  readonly id: string;
  readonly eventualityId: string;
  readonly recordedById: string;
  readonly recordedByLabel: string;
  readonly systolicBp: number | null;
  readonly diastolicBp: number | null;
  readonly heartRate: number | null;
  readonly respiratoryRate: number | null;
  readonly temperatureC: number | null;
  readonly oxygenSaturation: number | null;
  readonly weightKg: number | null;
  readonly heightCm: number | null;
  readonly bmi: number | null;
  readonly bloodGlucose: number | null;
  readonly notes: string | null;
  readonly recordedAt: string;
}

export interface ApsVitalSignsQueueItem {
  readonly eventualityId: string;
  readonly claimNumber: string | null;
  readonly queueNumber: string | null;
  readonly status: string;
  readonly admissionDate: string;
  readonly calledAt: string | null;
  readonly patientId: string;
  readonly patientName: string;
  readonly patientIdentityCard: string;
  readonly doctorId: string | null;
  readonly doctorName: string | null;
  readonly doctorSpecialty: string | null;
  readonly readingsCount: number;
  readonly latestVitalSigns: VitalSignsRecordView | null;
}
