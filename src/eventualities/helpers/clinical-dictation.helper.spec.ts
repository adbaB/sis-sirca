import { describe, expect, it } from 'vitest';
import {
  buildClinicalDictationSystemPrompt,
  parseAndSanitizeDictationResponse,
} from './clinical-dictation.helper';

describe('clinical-dictation.helper', () => {
  it('system prompt enforces clinical Spanish and explicitly excludes prescriptions/recipe', () => {
    const prompt = buildClinicalDictationSystemPrompt();
    expect(prompt).toContain('reasonForConsultation');
    expect(prompt).toContain('currentIllness');
    expect(prompt).toContain('physicalExam');
    expect(prompt).toContain('medicalReport');
    expect(prompt.toLowerCase()).toContain('récipe');
  });

  it('parses valid JSON (including fenced markdown JSON) and sanitizes empty values to null', () => {
    const raw = [
      '```json',
      JSON.stringify({
        reasonForConsultation: '  Cefalea frontal ',
        vitalSigns: { ta: '120/80', fc: '78', fr: '', temp: '37.2', satO2: '98', weight: null },
        currentIllness: 'Cuadro de 48 horas de evolución.',
        physicalExam: 'Normocéfalo, sin focalidad.',
        medicalReport: 'Se indica observación y estudios.',
        extraPrescription: 'Ibuprofeno 400mg',
      }),
      '```',
    ].join('\n');

    const parsed = parseAndSanitizeDictationResponse(raw);
    expect(parsed).toEqual({
      reasonForConsultation: 'Cefalea frontal',
      vitalSigns: {
        ta: '120/80',
        fc: '78',
        fr: null,
        temp: '37.2',
        satO2: '98',
        weight: null,
      },
      currentIllness: 'Cuadro de 48 horas de evolución.',
      physicalExam: 'Normocéfalo, sin focalidad.',
      medicalReport: 'Se indica observación y estudios.',
    });
    expect('extraPrescription' in parsed).toBe(false);
  });

  it('throws on malformed non-JSON model output', () => {
    expect(() => parseAndSanitizeDictationResponse('respuesta inválida sin json')).toThrow();
  });
});
