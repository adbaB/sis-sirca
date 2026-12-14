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
import { CreateMedicalServiceDto } from '../dto/create-medical-service.dto';
import { QueryMedicalServicesDto } from '../dto/query-medical-services.dto';
import { UpdateMedicalServiceDto } from '../dto/update-medical-service.dto';
import { MedicalServicesService } from '../services/medical-services.service';

@Controller('plans/medical-services')
export class MedicalServicesController {
  constructor(private readonly medicalServicesService: MedicalServicesService) {}

  @Post()
  @RequirePermissions('create:plans')
  create(@Body() createMedicalServiceDto: CreateMedicalServiceDto) {
    return this.medicalServicesService.create(createMedicalServiceDto);
  }

  @Get()
  @RequirePermissions(
    'read:plans',
    'create:contracts',
    'attend:aps',
    'attend:consultations',
    'audit:medical',
    'read:eventualities',
  )
  findAll(@Query() query: QueryMedicalServicesDto) {
    return this.medicalServicesService.findAll(query);
  }

  @Get(':id')
  @RequirePermissions(
    'read:plans',
    'create:contracts',
    'attend:aps',
    'attend:consultations',
    'audit:medical',
    'read:eventualities',
  )
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.medicalServicesService.findOne(id);
  }

  @Patch(':id')
  @RequirePermissions('update:plans')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() updateMedicalServiceDto: UpdateMedicalServiceDto,
  ) {
    return this.medicalServicesService.update(id, updateMedicalServiceDto);
  }

  @Delete(':id')
  @RequirePermissions('delete:plans')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.medicalServicesService.remove(id);
  }
}
