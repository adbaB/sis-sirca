import { Body, Controller, Post } from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators';
import { StructureClinicalDictationDto } from '../dto/structure-clinical-dictation.dto';
import { type StructuredClinicalDictation } from '../helpers/clinical-dictation.helper';
import { ClinicalDictationService } from '../services/clinical-dictation.service';

@Controller('eventualities')
export class EventualityClinicalDictationController {
  constructor(private readonly clinicalDictationService: ClinicalDictationService) {}

  /**
   * POST /eventualities/clinical-dictation/structure
   * Organiza el dictado clínico por voz en secciones estructuradas de evaluación médica (sin récipe).
   */
  @Post('clinical-dictation/structure')
  @RequirePermissions('attend:aps', 'attend:consultations', 'update:eventualities')
  async structureClinicalDictation(
    @Body() dto: StructureClinicalDictationDto,
  ): Promise<StructuredClinicalDictation> {
    return this.clinicalDictationService.structureTranscript(dto.transcript);
  }
}
