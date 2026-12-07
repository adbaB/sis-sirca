import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { RequirePermissions } from '../../auth/decorators';
import { MAX_UPLOAD_FILE_SIZE } from '../../common/constants/upload.constants';
import { AddProviderInvoiceDto } from '../dto/add-provider-invoice.dto';
import {
  RecalculateConsumptionRateDto,
  UpdateExtractionDetailsDto,
} from '../dto/update-extraction-details.dto';
import { UploadConsumptionSheetDto } from '../dto/upload-consumption-sheet.dto';
import { documentFileFilter } from '../helpers/eventuality-upload.helper';
import { EventualitiesService } from '../services/eventualities.service';

@Controller('eventualities')
export class EventualityConsumptionController {
  constructor(private readonly eventualitiesService: EventualitiesService) {}

  @Post(':id/consumption-sheet')
  @RequirePermissions(
    'update:eventualities',
    'review:eventuality-consumption',
    'manage:eventualities',
  )
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_FILE_SIZE },
      fileFilter: documentFileFilter,
    }),
  )
  async uploadConsumptionFile(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body() dto?: UploadConsumptionSheetDto,
  ) {
    if (!file) {
      throw new BadRequestException('Debe adjuntar el archivo de hoja de consumo.');
    }
    return this.eventualitiesService.processConsumptionFile(id, file, dto);
  }

  @Get(':id/extraction-details')
  @RequirePermissions(
    'read:eventualities',
    'update:eventualities',
    'review:eventuality-consumption',
    'manage:eventualities',
  )
  async getExtractionDetails(@Param('id', ParseUUIDPipe) id: string) {
    return this.eventualitiesService.getExtractionDetails(id);
  }

  @Put(':id/extraction-details')
  @RequirePermissions(
    'review:eventuality-consumption',
    'update:eventualities',
    'manage:eventualities',
  )
  async updateExtractionDetails(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExtractionDetailsDto,
  ) {
    return this.eventualitiesService.updateExtractionDetails(id, dto);
  }

  @Patch(':id/extraction-details/exchange-rate')
  @RequirePermissions(
    'review:eventuality-consumption',
    'update:eventualities',
    'manage:eventualities',
  )
  async recalculateConsumptionByDate(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecalculateConsumptionRateDto,
  ) {
    return this.eventualitiesService.recalculateConsumptionByDate(id, dto.exchangeRateDate);
  }

  @Post(':id/provider-invoices/extract')
  @RequirePermissions('manage:eventuality-invoices', 'update:eventualities', 'manage:eventualities')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_FILE_SIZE },
      fileFilter: documentFileFilter,
    }),
  )
  async extractProviderInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException('Debe adjuntar el archivo de la factura fiscal.');
    }
    return this.eventualitiesService.extractProviderInvoice(id, file);
  }

  @Post(':id/provider-invoices')
  @RequirePermissions('manage:eventuality-invoices', 'update:eventualities', 'manage:eventualities')
  async addProviderInvoice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AddProviderInvoiceDto,
  ) {
    return this.eventualitiesService.addProviderInvoice(id, dto);
  }

  @Post(':id/finalize-emergency')
  @RequirePermissions('manage:eventuality-invoices', 'update:eventualities', 'manage:eventualities')
  async finalizeEmergency(@Param('id', ParseUUIDPipe) id: string) {
    return this.eventualitiesService.finalizeEmergency(id);
  }
}
