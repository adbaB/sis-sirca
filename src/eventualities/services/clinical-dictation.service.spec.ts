import { Logger } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ExternalServiceException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import config from '../../config/configurations';
import { ClinicalDictationService } from './clinical-dictation.service';

describe('ClinicalDictationService', () => {
  let service: ClinicalDictationService;
  let mockCreateCompletion: ReturnType<typeof vi.fn>;

  const baseConfig = {
    openrouter: {
      apiKey: 'test-openrouter-key',
      model: 'openai/gpt-6.1-terra',
    },
    env: 'test',
  } as unknown as ConfigType<typeof config>;

  beforeEach(() => {
    service = new ClinicalDictationService(baseConfig);
    mockCreateCompletion = vi.fn();
    (service as unknown as { openai: { chat: { completions: { create: unknown } } } }).openai = {
      chat: { completions: { create: mockCreateCompletion } },
    };
  });

  it('structures dictated transcript into clinical sections without logging PHI', async () => {
    const logSpy = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const errSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    mockCreateCompletion.mockResolvedValueOnce({
      choices: [
        {
          message: {
            content: JSON.stringify({
              reasonForConsultation: 'Fiebre alta',
              vitalSigns: {
                ta: '110/70',
                fc: '90',
                fr: null,
                temp: '38.5',
                satO2: '98',
                weight: null,
              },
              currentIllness: 'Paciente con fiebre de 38.5 grados desde ayer.',
              physicalExam: 'Orofaringe hiperémica.',
              medicalReport: 'Manejo sintomático y control.',
            }),
          },
        },
      ],
    });

    const result = await service.structureTranscript(
      'Paciente con fiebre alta 38.5 desde ayer, tensión 110 70, orofaringe roja',
    );

    expect(result.reasonForConsultation).toBe('Fiebre alta');
    expect(result.vitalSigns.temp).toBe('38.5');
    expect(result.currentIllness).toContain('38.5');

    const loggedText = [...logSpy.mock.calls, ...errSpy.mock.calls].flat().join(' ');
    expect(loggedText).not.toContain('fiebre');
    expect(loggedText).not.toContain('Orofaringe');
    logSpy.mockRestore();
    errSpy.mockRestore();
  });

  it('throws InvalidDomainOperationException when transcript is empty or API key is missing in non-test', async () => {
    await expect(service.structureTranscript('   ')).rejects.toThrow(
      InvalidDomainOperationException,
    );

    const noKeyService = new ClinicalDictationService({
      openrouter: { apiKey: '', model: 'openai/gpt-6.1-terra' },
      env: 'production',
    } as unknown as ConfigType<typeof config>);
    await expect(noKeyService.structureTranscript('texto válido')).rejects.toThrow(
      ExternalServiceException,
    );
  });

  it('wraps OpenRouter errors in ExternalServiceException without exposing PHI', async () => {
    const errSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    mockCreateCompletion.mockRejectedValueOnce(new Error('OpenRouter 503 timeout'));

    await expect(
      service.structureTranscript('Paciente Juan Pérez con dolor torácico'),
    ).rejects.toThrow(ExternalServiceException);

    const loggedErrors = errSpy.mock.calls.flat().join(' ');
    expect(loggedErrors).not.toContain('Juan Pérez');
    expect(loggedErrors).not.toContain('dolor torácico');
    errSpy.mockRestore();
  });
});
