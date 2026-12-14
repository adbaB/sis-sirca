import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigType } from '@nestjs/config';
import OpenAI from 'openai';
import { getRequestId } from '../../common/context/request-context';
import {
  ExternalServiceException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { ErrorCode } from '../../common/exceptions/error-codes.enum';
import config from '../../config/configurations';
import {
  buildClinicalDictationSystemPrompt,
  parseAndSanitizeDictationResponse,
  type StructuredClinicalDictation,
} from '../helpers/clinical-dictation.helper';

const DEFAULT_DICTATION_MODEL = 'openai/gpt-6.1-terra';

@Injectable()
export class ClinicalDictationService {
  private readonly logger = new Logger(ClinicalDictationService.name);
  private openai: OpenAI;

  constructor(
    @Inject(config.KEY)
    private readonly configService: ConfigType<typeof config>,
  ) {
    const apiKey = this.configService.openrouter.apiKey;
    this.openai = new OpenAI({
      baseURL: 'https://openrouter.ai/api/v1',
      apiKey: apiKey || 'dummy-key-for-tests',
    });
  }

  /**
   * Organiza una transcripción de dictado médico en secciones clínicas estructuradas
   * sin registrar PHI en logs y excluyendo el récipe médico.
   */
  async structureTranscript(transcript: string): Promise<StructuredClinicalDictation> {
    const cleanTranscript = transcript.trim();
    if (!cleanTranscript) {
      throw new InvalidDomainOperationException('La transcripción clínica no puede estar vacía.');
    }

    const apiKey = this.configService.openrouter.apiKey;
    const isTestEnv = this.configService.env === 'test';
    if (!apiKey && !isTestEnv) {
      throw new ExternalServiceException(
        'OpenRouter',
        'El servicio de estructuración por voz no está configurado.',
      );
    }

    const model = this.configService.openrouter.model || DEFAULT_DICTATION_MODEL;
    const requestId = getRequestId() ?? 'n/a';
    const startedAt = Date.now();

    try {
      const response = await this.openai.chat.completions.create({
        model,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: buildClinicalDictationSystemPrompt() },
          { role: 'user', content: cleanTranscript },
        ],
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error('OpenRouter devolvió una respuesta vacía.');
      }

      const structured = parseAndSanitizeDictationResponse(content);
      this.logger.log(
        `Dictado clínico estructurado requestId=${requestId} durationMs=${Date.now() - startedAt}`,
      );
      return structured;
    } catch (error) {
      if (
        error instanceof InvalidDomainOperationException ||
        error instanceof ExternalServiceException
      ) {
        throw error;
      }
      this.logger.error(
        `Fallo estructurando dictado clínico requestId=${requestId} durationMs=${Date.now() - startedAt}`,
      );
      throw new ExternalServiceException(
        'OpenRouter',
        'No se pudo estructurar el dictado médico en este momento.',
        ErrorCode.EXTERNAL_SERVICE_ERROR,
        error instanceof Error ? error : undefined,
      );
    }
  }
}
