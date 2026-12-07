import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { Contract, ContractStatus } from '../entities/contract.entity';
import { ContractType } from '../enums/contract-type.enum';
import { ContractSuspensionService } from '../services/contract-suspension.service';

describe('ContractSuspensionService', () => {
  let service: ContractSuspensionService;
  let mockContractRepo: { findOne: jest.Mock; save: jest.Mock };
  let mockQr: Record<string, unknown>;

  const baseContract = (status: ContractStatus = ContractStatus.ACTIVE): Contract =>
    ({
      id: 'c-1',
      code: 'SIR-001-0001',
      status,
      contractType: ContractType.INDIVIDUAL,
      suspendedAt: null,
      inactivationReason: null,
    }) as unknown as Contract;

  beforeEach(async () => {
    mockContractRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation(async (c: Contract) => c),
    };

    const mockManager = {
      getRepository: jest.fn().mockReturnValue(mockContractRepo),
    };

    mockQr = {
      isTransactionActive: false,
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockImplementation(async () => {
        mockQr.isTransactionActive = true;
      }),
      commitTransaction: jest.fn().mockImplementation(async () => {
        mockQr.isTransactionActive = false;
      }),
      rollbackTransaction: jest.fn().mockImplementation(async () => {
        mockQr.isTransactionActive = false;
      }),
      release: jest.fn().mockResolvedValue(undefined),
      manager: mockManager,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ContractSuspensionService,
        {
          provide: DataSource,
          useValue: {
            createQueryRunner: jest.fn().mockReturnValue(mockQr),
          },
        },
      ],
    }).compile();

    service = module.get<ContractSuspensionService>(ContractSuspensionService);
  });

  it('suspends an ACTIVE contract, sets suspendedAt and trimmed reason', async () => {
    mockContractRepo.findOne.mockResolvedValue(baseContract(ContractStatus.ACTIVE));

    const result = await service.suspendManual('c-1', '  Mora administrativa  ');

    expect(mockContractRepo.findOne).toHaveBeenCalledWith({
      where: { id: 'c-1' },
      lock: { mode: 'pessimistic_write' },
    });
    expect(result.status).toBe(ContractStatus.SUSPENDED);
    expect(result.suspendedAt).toBeInstanceOf(Date);
    expect(result.inactivationReason).toBe('Mora administrativa');
    expect(mockContractRepo.save).toHaveBeenCalledTimes(1);
  });

  it('uses default suspension reason when none is provided', async () => {
    mockContractRepo.findOne.mockResolvedValue(baseContract(ContractStatus.ACTIVE));

    const result = await service.suspendManual('c-1');

    expect(result.status).toBe(ContractStatus.SUSPENDED);
    expect(result.inactivationReason).toBe('Suspendido manualmente por administración');
    expect(result.suspendedAt).toBeInstanceOf(Date);
  });

  it('throws EntityNotFoundException when contract does not exist', async () => {
    mockContractRepo.findOne.mockResolvedValue(null);

    await expect(service.suspendManual('missing-id')).rejects.toThrow(EntityNotFoundException);
    expect(mockContractRepo.save).not.toHaveBeenCalled();
  });

  it('throws InvalidDomainOperationException when contract is already SUSPENDED or INACTIVE', async () => {
    mockContractRepo.findOne.mockResolvedValue(baseContract(ContractStatus.SUSPENDED));
    await expect(service.suspendManual('c-1')).rejects.toThrow(InvalidDomainOperationException);

    mockContractRepo.findOne.mockResolvedValue(baseContract(ContractStatus.INACTIVE));
    await expect(service.suspendManual('c-1')).rejects.toThrow(InvalidDomainOperationException);
    expect(mockContractRepo.save).not.toHaveBeenCalled();
  });
});
