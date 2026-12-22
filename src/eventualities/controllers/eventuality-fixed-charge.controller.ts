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
} from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators';
import { CreateFixedChargeDto } from '../dto/create-fixed-charge.dto';
import { FindFixedChargesDto } from '../dto/find-fixed-charges.dto';
import { UpdateFixedChargeDto } from '../dto/update-fixed-charge.dto';
import { EventualityFixedChargeService } from '../services/eventuality-fixed-charge.service';

@Controller('eventualities')
export class EventualityFixedChargeController {
  constructor(private readonly fixedChargeService: EventualityFixedChargeService) {}

  @Get('config/fixed-charges')
  @RequirePermissions(
    'read:system-settings',
    'manage:system-settings',
    'configure:eventualities',
    'read:eventualities',
  )
  findAll(@Query() query: FindFixedChargesDto) {
    return this.fixedChargeService.findAll(query);
  }

  @Post('config/fixed-charges')
  @RequirePermissions('manage:system-settings', 'configure:eventualities')
  create(@Body() dto: CreateFixedChargeDto) {
    return this.fixedChargeService.create(dto);
  }

  @Patch('config/fixed-charges/:id')
  @RequirePermissions('manage:system-settings', 'configure:eventualities')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateFixedChargeDto) {
    return this.fixedChargeService.update(id, dto);
  }

  @Delete('config/fixed-charges/:id')
  @RequirePermissions('manage:system-settings', 'configure:eventualities')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.fixedChargeService.remove(id);
  }
}
