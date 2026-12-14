export interface StructuredVitalSigns {
  readonly ta: string | null;
  readonly fc: string | null;
  readonly fr: string | null;
  readonly temp: string | null;
  readonly satO2: string | null;
  readonly weight: string | null;
}

export interface StructuredClinicalDictation {
  readonly reasonForConsultation: string | null;
  readonly vitalSigns: StructuredVitalSigns;
  readonly currentIllness: string | null;
  readonly physicalExam: string | null;
  readonly medicalReport: string | null;
}

export function buildClinicalDictationSystemPrompt(): string {
  return [
    'Eres un asistente médico clínico que estructura dictados de voz en español médico profesional.',
    'Organiza únicamente los hechos mencionados en el dictado dentro de un JSON estricto con esta estructura exacta:',
    '{',
    '  "reasonForConsultation": string | null,',
    '  "vitalSigns": { "ta": string | null, "fc": string | null, "fr": string | null, "temp": string | null, "satO2": string | null, "weight": string | null },',
    '  "currentIllness": string | null,',
    '  "physicalExam": string | null,',
    '  "medicalReport": string | null',
    '}',
    'Reglas estrictas:',
    '1. NO inventes hallazgos, síntomas ni valores que no estén en el dictado; usa null cuando no se mencione un campo.',
    '2. Normaliza los signos vitales solo con su valor numérico/unidad corta (ej. ta: "120/80", temp: "37.5", satO2: "98").',
    '3. En currentIllness redacta la enfermedad actual y evolución; en physicalExam los hallazgos del examen físico; en medicalReport la conducta médica y resumen clínico.',
    '4. EXCLUYE estrictamente cualquier prescripción de récipe médico (nombres comerciales, dosis, posología o recetas); el récipe no forma parte de este formulario.',
    '5. Responde únicamente con el objeto JSON válido.',
  ].join('\n');
}

function sanitizeOptionalString(val: unknown): string | null {
  if (typeof val !== 'string') {
    if (typeof val === 'number' && Number.isFinite(val)) return String(val);
    return null;
  }
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('```')) {
    return trimmed
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
  }
  return trimmed;
}

export function parseAndSanitizeDictationResponse(rawContent: string): StructuredClinicalDictation {
  const cleaned = stripJsonCodeFence(rawContent);
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Respuesta JSON inválida para dictado clínico.');
  }

  const rawVitals =
    parsed.vitalSigns && typeof parsed.vitalSigns === 'object' && !Array.isArray(parsed.vitalSigns)
      ? (parsed.vitalSigns as Record<string, unknown>)
      : {};

  return {
    reasonForConsultation: sanitizeOptionalString(parsed.reasonForConsultation),
    vitalSigns: {
      ta: sanitizeOptionalString(rawVitals.ta),
      fc: sanitizeOptionalString(rawVitals.fc),
      fr: sanitizeOptionalString(rawVitals.fr),
      temp: sanitizeOptionalString(rawVitals.temp),
      satO2: sanitizeOptionalString(rawVitals.satO2),
      weight: sanitizeOptionalString(rawVitals.weight),
    },
    currentIllness: sanitizeOptionalString(parsed.currentIllness),
    physicalExam: sanitizeOptionalString(parsed.physicalExam),
    medicalReport: sanitizeOptionalString(parsed.medicalReport),
  };
}
