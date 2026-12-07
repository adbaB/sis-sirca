import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentUser, RequirePermissions } from '../../auth/decorators';
import type { JwtPayload } from '../../auth/guards/auth.guard';
import {
  DispatchEventualityInventoryDto,
  ReturnEventualityInventoryDto,
} from '../dto/dispatch-eventuality-inventory.dto';
import { EventualityInventoryService } from '../services/eventuality-inventory.service';

@Controller('eventualities')
export class EventualityInventoryController {
  constructor(private readonly eventualityInventoryService: EventualityInventoryService) {}

  @Post(':id/inventory-dispatch')
  @RequirePermissions('manage:eventualities', 'update:eventualities', 'manage:inventory-stock')
  async dispatchFromInventory(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DispatchEventualityInventoryDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.eventualityInventoryService.dispatchFromInventory(id, dto, user?.userId);
  }

  @Post(':id/inventory-dispatch/:detailId/return')
  @RequirePermissions('manage:eventualities', 'update:eventualities', 'manage:inventory-stock')
  async returnToInventory(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('detailId', ParseUUIDPipe) detailId: string,
    @Body() dto: ReturnEventualityInventoryDto,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.eventualityInventoryService.returnToInventory(id, detailId, dto, user?.userId);
  }
}
