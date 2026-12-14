import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { QueryDoctorInterconsultationsDto } from '../dto/query-doctor-interconsultations.dto';
import { SaveInterconsultationDto } from '../dto/save-interconsultation.dto';
import { EventualityInterconsultationService } from '../services/eventuality-interconsultation.service';

@Controller('eventualities')
export class EventualityInterconsultationController {
  constructor(private readonly interconsultationService: EventualityInterconsultationService) {}

  /**
   * GET /eventualities/doctor/interconsultations
   * Lista las interconsultas asignadas al médico autenticado dentro de eventualidades APS.
   */
  @Get('doctor/interconsultations')
  @RequirePermissions('attend:aps', 'attend:consultations', 'audit:medical', 'read:eventualities')
  async findForDoctor(
    @CurrentUser() user: JwtPayload,
    @Query() query: QueryDoctorInterconsultationsDto,
  ) {
    return this.interconsultationService.findForDoctor(user.userId, query);
  }

  /**
   * POST /eventualities/interconsultations/:interconsultationId/start
   * Inicia la atención de una interconsulta asignada (PENDING -> IN_PROGRESS).
   */
  @Post('interconsultations/:interconsultationId/start')
  @RequirePermissions('attend:aps', 'attend:consultations', 'update:eventualities')
  async startInterconsultation(
    @Param('interconsultationId', ParseUUIDPipe) interconsultationId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.interconsultationService.startInterconsultation(interconsultationId, user.userId);
  }

  /**
   * PUT /eventualities/:id/interconsultations/:interconsultationId
   * Guarda borrador o finaliza el informe de egreso de una interconsulta sobre la misma eventualidad.
   */
  @Put(':id/interconsultations/:interconsultationId')
  @RequirePermissions('attend:aps', 'attend:consultations', 'update:eventualities')
  async saveInterconsultation(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('interconsultationId', ParseUUIDPipe) interconsultationId: string,
    @Body() dto: SaveInterconsultationDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.interconsultationService.saveInterconsultation(
      id,
      interconsultationId,
      dto,
      user.userId,
    );
  }
}
