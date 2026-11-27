import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import { EventualitiesService } from '../services/eventualities.service';
import { EventualityStatisticsService } from '../services/eventuality-statistics.service';
import { CreateEmergencyDto } from '../dto/create-emergency.dto';
import { CreateApsDto } from '../dto/create-aps.dto';
import { CreateFromRequestsDto } from '../dto/create-from-requests.dto';
import { CreateGeneralEventualityDto } from '../dto/create-general-eventuality.dto';
import { SaveApsConsultationDto } from '../dto/save-aps-consultation.dto';
import { FindServiceRequestsDto } from '../dto/find-service-requests.dto';
import { UploadMedicalReportDto } from '../dto/upload-medical-report.dto';
import { UpdateMedicalReportDataDto } from '../dto/update-medical-report-data.dto';
import { FindEventualitiesDto } from '../dto/find-eventualities.dto';
import { GetDailyEventualityStatsDto } from '../dto/get-daily-eventuality-stats.dto';
import { UpdateConsumptionAlertConfigDto } from '../dto/update-consumption-alert-config.dto';
import { RejectEventualityDto } from '../dto/reject-eventuality.dto';
import { documentFileFilter } from '../helpers/eventuality-upload.helper';
import { MAX_UPLOAD_FILE_SIZE } from '../../common/constants/upload.constants';

@Controller('eventualities')
export class EventualitiesController {
  constructor(
    private readonly eventualitiesService: EventualitiesService,
    private readonly eventualityStatisticsService: EventualityStatisticsService,
  ) {}

  @Get('stats/daily')
  @RequirePermissions('read:eventualities', 'read:statistics')
  async getDailyStats(@Query() query: GetDailyEventualityStatsDto) {
    return this.eventualityStatisticsService.getDailyCreatedStats(query.month, query.year);
  }

  @Get('settings/consumption-alert')
  @RequirePermissions('read:eventualities')
  async getConsumptionAlertConfig() {
    return this.eventualitiesService.getConsumptionAlertConfig();
  }

  @Put('settings/consumption-alert')
  @RequirePermissions('configure:eventualities')
  async updateConsumptionAlertConfig(@Body() dto: UpdateConsumptionAlertConfigDto) {
    return this.eventualitiesService.updateConsumptionAlertConfig(dto);
  }

  @Post('emergency')
  @RequirePermissions('create:eventualities')
  async createEmergency(@Body() dto: CreateEmergencyDto) {
    return this.eventualitiesService.createEmergency(dto);
  }

  @Post('aps')
  @RequirePermissions('create:eventualities')
  async createAps(@Body() dto: CreateApsDto) {
    return this.eventualitiesService.createAps(dto);
  }

  @Post('from-requests')
  @RequirePermissions('create:eventualities')
  async createFromRequests(@Body() dto: CreateFromRequestsDto) {
    return this.eventualitiesService.createFromRequests(dto);
  }

  @Post('general')
  @RequirePermissions('create:eventualities')
  async createGeneralEventuality(@Body() dto: CreateGeneralEventualityDto) {
    return this.eventualitiesService.createGeneralEventuality(dto);
  }

  @Get('doctor/dashboard')
  @RequirePermissions('attend:aps', 'attend:consultations', 'audit:medical', 'read:eventualities')
  async getDoctorDashboardStats(@CurrentUser() user: JwtPayload) {
    return this.eventualitiesService.getDoctorDashboardStats(user.userId);
  }

  @Get('doctor/queue')
  @RequirePermissions('attend:aps', 'audit:medical', 'read:eventualities')
  async getDoctorQueue(
    @CurrentUser() user: JwtPayload,
    @Query('filter') filter?: 'QUEUE' | 'ATTENDED',
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.eventualitiesService.getDoctorQueue(
      user.userId,
      filter || 'QUEUE',
      page ? parseInt(page, 10) : 1,
      limit ? parseInt(limit, 10) : 20,
    );
  }

  @Get('service-requests')
  @RequirePermissions('read:eventualities')
  async getServiceRequests(@Query() query: FindServiceRequestsDto) {
    return this.eventualitiesService.getServiceRequests(query);
  }

  @Patch('service-requests/:requestId/cancel')
  @RequirePermissions('update:eventualities')
  async cancelServiceRequest(
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Body('reason') reason?: string,
  ) {
    return this.eventualitiesService.cancelServiceRequest(requestId, reason);
  }

  @Post(':id/approve')
  @RequirePermissions('approve:eventualities', 'manage:eventualities', 'update:eventualities')
  async approveEmergency(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user?: JwtPayload) {
    return this.eventualitiesService.approveEmergency(id, user);
  }

  @Post(':id/reject')
  @RequirePermissions('reject:eventualities', 'manage:eventualities', 'update:eventualities')
  async rejectEmergency(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectEventualityDto,
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.eventualitiesService.rejectEmergency(id, dto, user);
  }

  @Get()
  @RequirePermissions('read:eventualities')
  async findAll(@Query() query: FindEventualitiesDto) {
    return this.eventualitiesService.findAll(query);
  }

  @Get(':id')
  @RequirePermissions('read:eventualities', 'attend:aps', 'attend:consultations', 'audit:medical')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.eventualitiesService.findOne(id);
  }

  @Post(':id/claim-patient')
  @RequirePermissions('attend:aps', 'update:eventualities')
  async claimPatient(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.eventualitiesService.claimPatient(id, user.userId);
  }

  @Put(':id/aps-consultation')
  @RequirePermissions('attend:aps', 'attend:consultations', 'update:eventualities')
  async saveApsConsultation(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveApsConsultationDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.eventualitiesService.saveApsConsultation(id, dto, user.userId);
  }

  @Post(':id/medical-report')
  @RequirePermissions(
    'update:eventualities',
    'manage:eventualities',
    'attend:aps',
    'attend:consultations',
  )
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_FILE_SIZE },
      fileFilter: documentFileFilter,
    }),
  )
  async uploadMedicalReport(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UploadMedicalReportDto,
    @UploadedFile() file?: Express.Multer.File,
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.eventualitiesService.uploadMedicalReport(id, dto, file, user?.userId);
  }

  @Get(':id/medical-report')
  @RequirePermissions(
    'read:eventualities',
    'update:eventualities',
    'manage:eventualities',
    'attend:aps',
    'attend:consultations',
    'audit:medical',
  )
  async getMedicalReport(@Param('id', ParseUUIDPipe) id: string) {
    return this.eventualitiesService.getMedicalReport(id);
  }

  @Patch(':id/medical-report')
  @RequirePermissions(
    'update:eventualities',
    'manage:eventualities',
    'attend:aps',
    'attend:consultations',
  )
  async updateMedicalReportData(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMedicalReportDataDto,
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.eventualitiesService.updateMedicalReportData(id, dto, user?.userId);
  }
}
