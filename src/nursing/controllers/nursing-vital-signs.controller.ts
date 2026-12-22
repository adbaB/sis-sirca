import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { CreateVitalSignsDto } from '../dto/create-vital-signs.dto';
import { QueryApsVitalSignsDto } from '../dto/query-aps-vital-signs.dto';
import { NursingVitalSignsService } from '../services/nursing-vital-signs.service';

@Controller('nursing/vital-signs')
export class NursingVitalSignsController {
  constructor(private readonly vitalSignsService: NursingVitalSignsService) {}

  @Get('aps-queue')
  @RequirePermissions('read:nursing', 'apply:treatments')
  getApsQueue(@Query() query: QueryApsVitalSignsDto) {
    return this.vitalSignsService.getApsQueue(query);
  }

  @Get('eventuality/:eventualityId')
  @RequirePermissions(
    'read:nursing',
    'apply:treatments',
    'attend:aps',
    'attend:consultations',
    'read:eventualities',
  )
  findByEventuality(@Param('eventualityId', ParseUUIDPipe) eventualityId: string) {
    return this.vitalSignsService.findByEventuality(eventualityId);
  }

  @Post()
  @RequirePermissions('read:nursing', 'apply:treatments')
  create(@Body() dto: CreateVitalSignsDto, @CurrentUser() user: JwtPayload) {
    return this.vitalSignsService.create(dto, user.userId);
  }
}
