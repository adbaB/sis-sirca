import {
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators';
import { CreatePersonDto } from '../dto/create-person.dto';
import { QueryPersonBenefitsDto } from '../dto/query-person-benefits.dto';
import { TypeIdentityCard } from '../entities/person.entity';
import { PersonBenefitsService } from '../services/person-benefits.service';
import { PersonsService } from '../services/persons.service';

@Controller('persons')
export class PersonsController {
  constructor(
    private readonly personsService: PersonsService,
    private readonly personBenefitsService: PersonBenefitsService,
  ) {}

  @Post()
  @RequirePermissions('create:contracts', 'create:persons')
  create(@Body() createPersonDto: CreatePersonDto) {
    return this.personsService.create(createPersonDto);
  }

  @Get()
  @RequirePermissions('read:contracts', 'read:persons')
  findAll() {
    return this.personsService.findAll();
  }

  @Get('by-identity/:type/:number')
  @RequirePermissions('read:contracts', 'read:persons')
  async findByIdentityCard(
    @Param('type', new ParseEnumPipe(TypeIdentityCard)) type: string,
    @Param('number') number: string,
  ) {
    const person = await this.personsService.findByIdentityCard(number, type as TypeIdentityCard);
    if (!person) {
      throw new NotFoundException(`Person with cedula ${type}-${number} not found`);
    }
    return person;
  }

  @Get(':id/benefits')
  @RequirePermissions(
    'read:persons',
    'read:contracts',
    'read:eventualities',
    'create:eventualities',
    'create:advisor-payments',
    'attend:aps',
    'attend:consultations',
    'audit:medical',
  )
  getPersonBenefits(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query?: QueryPersonBenefitsDto,
  ) {
    const hasQuery = Boolean(
      query?.contractPersonId || query?.search || query?.serviceType || query?.categoryId,
    );
    return hasQuery
      ? this.personBenefitsService.getPersonBenefits(id, query)
      : this.personBenefitsService.getPersonBenefits(id);
  }

  @Get(':id')
  @RequirePermissions('read:contracts', 'read:persons')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.personsService.findOne(id);
  }

  @Delete(':id')
  @RequirePermissions('delete:contracts', 'delete:persons')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.personsService.remove(id);
  }
}
