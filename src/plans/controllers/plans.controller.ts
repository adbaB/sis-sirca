import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { RequirePermissions } from '../../auth/decorators';
import { BatchCreatePlanServicesDto } from '../dto/batch-create-plan-services.dto';
import { CreatePlanServiceDto } from '../dto/create-plan-service.dto';
import { CreatePlanDto } from '../dto/create-plan.dto';
import { QueryPlanServicesDto } from '../dto/query-plan-services.dto';
import { UpdatePlanServiceDto } from '../dto/update-plan-service.dto';
import { UpdatePlanDto } from '../dto/update-plan.dto';
import { PlanCloningService } from '../services/plan-cloning.service';
import { PlanPdfService } from '../services/plan-pdf.service';
import { PlanServicesService } from '../services/plan-services.service';
import { PlansService } from '../services/plans.service';

@Controller('plans')
export class PlansController {
  constructor(
    private readonly plansService: PlansService,
    private readonly planServicesService: PlanServicesService,
    private readonly planCloningService: PlanCloningService,
    private readonly planPdfService: PlanPdfService,
  ) {}

  @Post()
  @RequirePermissions('create:plans')
  create(@Body() createPlanDto: CreatePlanDto) {
    return this.plansService.create(createPlanDto);
  }

  @Get()
  @RequirePermissions('read:plans', 'create:contracts')
  findAll() {
    return this.plansService.findAll();
  }

  @Get(':id')
  @RequirePermissions('read:plans', 'create:contracts')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.plansService.findOne(id);
  }

  @Get(':id/pdf')
  @RequirePermissions('read:plans', 'create:contracts')
  async downloadPdf(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response): Promise<void> {
    const { pdfBuffer, filename } = await this.planPdfService.generatePlanPdf(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Content-Length': pdfBuffer.length,
    });
    res.end(pdfBuffer);
  }

  @Patch(':id')
  @RequirePermissions('update:plans')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() updatePlanDto: UpdatePlanDto) {
    return this.plansService.update(id, updatePlanDto);
  }

  @Delete(':id')
  @RequirePermissions('delete:plans')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.plansService.remove(id);
  }

  @Post(':id/services/batch')
  @RequirePermissions('update:plans')
  createServicesBatch(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() batchDto: BatchCreatePlanServicesDto,
  ) {
    return this.planServicesService.createBatch(id, batchDto);
  }

  @Post(':id/services')
  @RequirePermissions('update:plans')
  createService(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() createPlanServiceDto: CreatePlanServiceDto,
  ) {
    return this.planServicesService.create(id, createPlanServiceDto);
  }

  @Get(':id/services')
  @RequirePermissions('read:plans', 'create:contracts')
  findServices(@Param('id', ParseUUIDPipe) id: string, @Query() query: QueryPlanServicesDto) {
    const hasFilters = Boolean(query.search || query.serviceType || query.categoryId);
    if (!hasFilters) {
      return this.planServicesService.findByPlan(id, query.grouped);
    }
    return this.planServicesService.findByPlan(id, query.grouped, {
      search: query.search,
      serviceType: query.serviceType,
      categoryId: query.categoryId,
    });
  }

  @Get(':id/services/:planServiceId')
  @RequirePermissions('read:plans', 'create:contracts')
  findService(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('planServiceId', ParseUUIDPipe) planServiceId: string,
  ) {
    return this.planServicesService.findOne(id, planServiceId);
  }

  @Patch(':id/services/:planServiceId')
  @RequirePermissions('update:plans')
  updateService(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('planServiceId', ParseUUIDPipe) planServiceId: string,
    @Body() updateDto: UpdatePlanServiceDto,
  ) {
    return this.planServicesService.update(id, planServiceId, updateDto);
  }

  @Delete(':id/services/:planServiceId')
  @RequirePermissions('update:plans')
  removeService(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('planServiceId', ParseUUIDPipe) planServiceId: string,
  ) {
    return this.planServicesService.remove(id, planServiceId);
  }

  @Post(':id/clone-services-from/:sourcePlanId')
  @RequirePermissions('update:plans')
  cloneServices(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('sourcePlanId', ParseUUIDPipe) sourcePlanId: string,
  ) {
    return this.planCloningService.cloneServices(id, sourcePlanId);
  }
}
