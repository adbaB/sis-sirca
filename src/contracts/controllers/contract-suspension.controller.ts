import { Body, Controller, Param, ParseUUIDPipe, Patch } from '@nestjs/common';
import { RequirePermissions } from '../../auth/decorators';
import { SuspendContractDto } from '../dto/suspend-contract.dto';
import { ContractsService } from '../services/contracts.service';

@Controller('contracts')
export class ContractSuspensionController {
  constructor(private readonly contractsService: ContractsService) {}

  /**
   * Suspende manualmente un contrato activo y persiste su marca temporal `suspendedAt`.
   */
  @Patch(':id/suspend')
  @RequirePermissions('update:contracts')
  suspend(@Param('id', ParseUUIDPipe) id: string, @Body() dto?: SuspendContractDto) {
    return this.contractsService.suspend(id, dto);
  }
}
