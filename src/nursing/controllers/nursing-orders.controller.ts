import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { CancelTreatmentOrderDto } from '../dto/cancel-treatment-order.dto';
import { CreateTreatmentOrderDto } from '../dto/create-treatment-order.dto';
import { ExecuteTreatmentOrderDto } from '../dto/execute-treatment-order.dto';
import { QueryNursingOrdersDto } from '../dto/query-nursing-orders.dto';
import { NursingOrdersCommandService } from '../services/nursing-orders-command.service';
import { NursingOrdersQueryService } from '../services/nursing-orders-query.service';
import { NursingPdfService } from '../services/nursing-pdf.service';
import { NursingTreatmentExecutionService } from '../services/nursing-treatment-execution.service';

@Controller('nursing')
export class NursingOrdersController {
  constructor(
    private readonly queryService: NursingOrdersQueryService,
    private readonly commandService: NursingOrdersCommandService,
    private readonly executionService: NursingTreatmentExecutionService,
    private readonly nursingPdfService: NursingPdfService,
  ) {}

  @Get('orders')
  @RequirePermissions(
    'read:nursing',
    'apply:treatments',
    'attend:aps',
    'attend:consultations',
    'read:eventualities',
  )
  findAll(@Query() query: QueryNursingOrdersDto) {
    return this.queryService.findAll(query);
  }

  @Get('orders/summary')
  @RequirePermissions('read:nursing', 'apply:treatments')
  getQueueSummary() {
    return this.queryService.getQueueSummary();
  }

  @Get('orders/:id/pdf')
  @RequirePermissions(
    'read:nursing',
    'apply:treatments',
    'attend:aps',
    'attend:consultations',
    'read:eventualities',
  )
  async downloadOrderPdf(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const result = await this.nursingPdfService.generateOrderPdf(id);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${result.filename}"`,
      'Content-Length': result.pdfBuffer.length,
    });
    res.end(result.pdfBuffer);
  }

  @Get('orders/:id')
  @RequirePermissions(
    'read:nursing',
    'apply:treatments',
    'attend:aps',
    'attend:consultations',
    'read:eventualities',
  )
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.queryService.findOne(id);
  }

  @Post('orders')
  @RequirePermissions(
    'create:treatment-orders',
    'attend:aps',
    'attend:consultations',
    'manage:eventualities',
    'update:eventualities',
  )
  createOrder(@Body() dto: CreateTreatmentOrderDto, @CurrentUser() user: JwtPayload) {
    return this.commandService.createManualOrder(dto, user.userId);
  }

  @Patch('orders/:id/start')
  @RequirePermissions('apply:treatments')
  startOrder(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: JwtPayload) {
    return this.commandService.startOrder(id, user.userId);
  }

  @Post('orders/:id/execute')
  @RequirePermissions('apply:treatments')
  executeOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExecuteTreatmentOrderDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.executionService.executeOrder(id, dto, user.userId);
  }

  @Patch('orders/:id/cancel')
  @RequirePermissions('apply:treatments', 'create:treatment-orders', 'manage:eventualities')
  cancelOrder(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelTreatmentOrderDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.commandService.cancelOrder(id, dto, user.userId);
  }
}
