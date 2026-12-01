import { Controller, Get, Query } from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators';
import {
  type ConsultationAvailabilityResponse,
  type ConsultationFairnessStatusResponse,
  GetConsultationAvailabilityDto,
  GetConsultationFairnessStatusDto,
} from '../dto/consultation-fairness.dto';
import { ConsultationFairnessService } from '../services/consultation-fairness.service';

@Controller('eventualities')
export class EventualityConsultationFairnessController {
  constructor(private readonly consultationFairnessService: ConsultationFairnessService) {}

  /**
   * GET /eventualities/consultations/fairness-status?contractPersonId=...
   * Retorna el tier de prioridad, contadores y horizonte permitido del afiliado.
   */
  @Get('consultations/fairness-status')
  @RequirePermissions(
    'create:eventualities',
    'create:advisor-payments',
    'attend:aps',
    'attend:consultations',
  )
  async getFairnessStatus(
    @Query() query: GetConsultationFairnessStatusDto,
  ): Promise<ConsultationFairnessStatusResponse> {
    return this.consultationFairnessService.getFairnessStatus(query.contractPersonId);
  }

  /**
   * GET /eventualities/consultations/availability
   * Retorna los turnos del médico filtrados por horizonte y cupos reservados (Fairness).
   */
  @Get('consultations/availability')
  @RequirePermissions(
    'create:eventualities',
    'create:advisor-payments',
    'attend:aps',
    'attend:consultations',
  )
  async getAvailability(
    @Query() query: GetConsultationAvailabilityDto,
  ): Promise<ConsultationAvailabilityResponse> {
    return this.consultationFairnessService.getEligibleAvailability(query);
  }
}
