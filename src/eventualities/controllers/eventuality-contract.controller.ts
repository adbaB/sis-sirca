import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators';
import { FindContractAffiliateEventualitiesDto } from '../dto/find-contract-affiliate-eventualities.dto';
import { EventualityContractOverviewService } from '../services/eventuality-contract-overview.service';

@Controller('eventualities')
export class EventualityContractController {
  constructor(private readonly overviewService: EventualityContractOverviewService) {}

  @Get('contracts/:contractId/overview')
  @RequirePermissions('read:eventualities', 'read:reports', 'audit:medical')
  getContractOverview(@Param('contractId', ParseUUIDPipe) contractId: string) {
    return this.overviewService.getContractOverview(contractId);
  }

  @Get('contracts/:contractId/affiliates/:contractPersonId')
  @RequirePermissions('read:eventualities', 'read:reports', 'audit:medical')
  getAffiliateEventualities(
    @Param('contractId', ParseUUIDPipe) contractId: string,
    @Param('contractPersonId', ParseUUIDPipe) contractPersonId: string,
    @Query() query: FindContractAffiliateEventualitiesDto,
  ) {
    return this.overviewService.getAffiliateEventualities(contractId, contractPersonId, query);
  }
}
