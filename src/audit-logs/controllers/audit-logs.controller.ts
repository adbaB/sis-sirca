import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators';
import { FindAuditLogsDto } from '../dto/find-audit-logs.dto';
import { GetAuditLogsSummaryDto } from '../dto/get-audit-logs-summary.dto';
import { AuditLogsQueryService } from '../services/audit-logs-query.service';

@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly auditLogsQueryService: AuditLogsQueryService) {}

  @Get()
  @RequirePermissions('read:audit-logs')
  findAll(@Query() query: FindAuditLogsDto) {
    return this.auditLogsQueryService.findAll(query);
  }

  @Get('summary')
  @RequirePermissions('read:audit-logs')
  getSummary(@Query() query: GetAuditLogsSummaryDto) {
    return this.auditLogsQueryService.getSummary(query);
  }

  @Get('actors')
  @RequirePermissions('read:audit-logs')
  getActors() {
    return this.auditLogsQueryService.getActors();
  }

  @Get(':id')
  @RequirePermissions('read:audit-logs')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.auditLogsQueryService.findOne(id);
  }
}
