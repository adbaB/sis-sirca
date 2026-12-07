import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { resolveQueryRunner } from '../../common/context/request-context';
import { Transactional } from '../../common/decorators/transactional.decorator';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { getCaracasNow } from '../../common/utils/date.util';
import { Contract, ContractStatus } from '../entities/contract.entity';

const DEFAULT_MANUAL_SUSPENSION_REASON = 'Suspendido manualmente por administración';

@Injectable()
export class ContractSuspensionService {
  private readonly logger = new Logger(ContractSuspensionService.name);

  constructor(private readonly dataSource: DataSource) {}

  /**
   * Suspende manualmente un contrato en estado ACTIVE con bloqueo pesimista
   * y registra la marca temporal exacta `suspendedAt` en zona America/Caracas.
   */
  @Transactional()
  async suspendManual(contractId: string, reason?: string): Promise<Contract> {
    const qr = resolveQueryRunner(undefined, this.dataSource);
    const contractRepo = qr.manager.getRepository(Contract);

    const lockedContract = await contractRepo.findOne({
      where: { id: contractId },
      lock: { mode: 'pessimistic_write' },
    });

    if (!lockedContract) {
      throw new EntityNotFoundException('Contrato', contractId);
    }

    if (lockedContract.status !== ContractStatus.ACTIVE) {
      throw new InvalidDomainOperationException(
        `Solo se pueden suspender contratos en estado ACTIVE. Estado actual: ${lockedContract.status}`,
      );
    }

    const trimmedReason = reason?.trim();
    lockedContract.status = ContractStatus.SUSPENDED;
    lockedContract.suspendedAt = getCaracasNow().toJSDate();
    lockedContract.inactivationReason =
      trimmedReason && trimmedReason.length > 0 ? trimmedReason : DEFAULT_MANUAL_SUSPENSION_REASON;

    const saved = await contractRepo.save(lockedContract);
    this.logger.log(`Contract suspended manually: contractId=${saved.id}, code=${saved.code}`);
    return saved;
  }
}
