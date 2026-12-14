import { Body, Controller, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import { CancelEventualityDto } from '../dto/cancel-eventuality.dto';
import { EventualityCancellationService } from '../services/eventuality-cancellation.service';

@Controller('eventualities')
export class EventualityCancellationController {
  constructor(private readonly cancellationService: EventualityCancellationService) {}

  @Patch(':id/cancel')
  @RequirePermissions('cancel:eventualities')
  async cancelEventuality(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelEventualityDto,
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.cancellationService.cancelEventuality(id, dto, user?.userId);
  }
}
