import { describe, expect, it } from 'vitest';
import { calculateBmi, hasAnyVitalSign } from './vital-signs.helper';

describe('vital-signs.helper', () => {
  describe('calculateBmi', () => {
    it('calculates BMI rounded to 1 decimal place for valid weight and height', () => {
      // 70 kg / (1.75 m)^2 = 22.8571... -> 22.9
      expect(calculateBmi(70, 175)).toBe(22.9);
      // 81 kg / (1.80 m)^2 = 25.0
      expect(calculateBmi(81, 180)).toBe(25);
    });

    it('returns null when weight or height is missing', () => {
      expect(calculateBmi(null, 175)).toBeNull();
      expect(calculateBmi(70, null)).toBeNull();
      expect(calculateBmi(undefined, undefined)).toBeNull();
    });

    it('returns null when weight or height is zero or negative', () => {
      expect(calculateBmi(0, 175)).toBeNull();
      expect(calculateBmi(70, 0)).toBeNull();
      expect(calculateBmi(-5, 170)).toBeNull();
      expect(calculateBmi(70, -170)).toBeNull();
    });
  });

  describe('hasAnyVitalSign', () => {
    it('returns false when all vital sign measurements are null or undefined', () => {
      expect(hasAnyVitalSign({})).toBe(false);
      expect(
        hasAnyVitalSign({
          systolicBp: null,
          diastolicBp: undefined,
          heartRate: null,
          respiratoryRate: null,
          temperatureC: null,
          oxygenSaturation: null,
          weightKg: null,
          heightCm: null,
          bloodGlucose: null,
        }),
      ).toBe(false);
    });

    it('returns true when at least one numeric vital sign measurement is provided', () => {
      expect(hasAnyVitalSign({ temperatureC: 36.8 })).toBe(true);
      expect(hasAnyVitalSign({ systolicBp: 120, diastolicBp: 80 })).toBe(true);
      expect(hasAnyVitalSign({ bloodGlucose: 95 })).toBe(true);
    });
  });
});
