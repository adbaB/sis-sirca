import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EntityManager, Repository } from 'typeorm';
import {
  EntityNotFoundException,
  InvalidDomainOperationException,
} from '../../common/exceptions/domain-exceptions';
import { ContractPerson } from '../../contracts/entities/contract-person.entity';
import { Eventuality } from '../../eventualities/entities/eventuality.entity';
import { User } from '../../users/entities/user.entity';
import { StaffDispensationRecord } from '../entities/staff-dispensation-record.entity';
import { StaffDispensationService } from './staff-dispensation.service';

describe('StaffDispensationService', () => {
  let service: StaffDispensationService;
  let mockRecordRepo: { createQueryBuilder: ReturnType<typeof vi.fn> };

  const authorizerUuid = '11111111-2222-4333-8444-555555555555';

  beforeEach(() => {
    mockRecordRepo = {
      createQueryBuilder: vi.fn(),
    };
    service = new StaffDispensationService(
      mockRecordRepo as unknown as Repository<StaffDispensationRecord>,
    );
  });

  describe('resolveTargetIfInternalStaff', () => {
    it('resuelve contrato interno desde eventualityId cuando isInternalStaff = true', async () => {
      const mockEventualityRepo = {
        findOne: vi.fn().mockResolvedValue({
          id: 'evt-1',
          contractPersonId: 'cp-1',
          contractPerson: {
            id: 'cp-1',
            contract: { id: 'c-staff', isInternalStaff: true },
          },
        }),
      };
      const mockEm = {
        getRepository: vi.fn().mockReturnValue(mockEventualityRepo),
      } as unknown as EntityManager;

      const result = await service.resolveTargetIfInternalStaff(mockEm, {
        eventualityId: 'evt-1',
      });

      expect(result).toEqual({
        contractId: 'c-staff',
        contractPersonId: 'cp-1',
        eventualityId: 'evt-1',
      });
    });

    it('resuelve contrato interno desde contractPersonId y retorna null si no es interno', async () => {
      const mockCpRepo = {
        findOne: vi
          .fn()
          .mockResolvedValueOnce({
            id: 'cp-staff',
            contract: { id: 'c-staff', isInternalStaff: true },
          })
          .mockResolvedValueOnce({
            id: 'cp-std',
            contract: { id: 'c-std', isInternalStaff: false },
          }),
      };
      const mockEm = {
        getRepository: vi.fn().mockReturnValue(mockCpRepo),
      } as unknown as EntityManager;

      await expect(
        service.resolveTargetIfInternalStaff(mockEm, { contractPersonId: 'cp-staff' }),
      ).resolves.toEqual({
        contractId: 'c-staff',
        contractPersonId: 'cp-staff',
        eventualityId: null,
      });

      await expect(
        service.resolveTargetIfInternalStaff(mockEm, { contractPersonId: 'cp-std' }),
      ).resolves.toBeNull();
    });
  });

  describe('recordDispensation', () => {
    it('valida autorizador activo, resuelve nombre y persiste StaffDispensationRecord', async () => {
      const mockUserRepo = {
        findOne: vi.fn().mockResolvedValue({
          id: authorizerUuid,
          email: 'dir@sirca.com',
          isActive: true,
          doctor: { firstName: 'Luis', lastName: 'Mendoza' },
          advisor: null,
        }),
      };
      const mockSaveRepo = {
        create: vi.fn((payload: Record<string, unknown>) => ({ id: 'rec-1', ...payload })),
        save: vi.fn(async (entity: Record<string, unknown>) => entity),
      };
      const mockEm = {
        getRepository: vi.fn((entity: unknown) => {
          if (entity === User) return mockUserRepo;
          if (entity === StaffDispensationRecord) return mockSaveRepo;
          if (entity === Eventuality || entity === ContractPerson) return {};
          return {};
        }),
      } as unknown as EntityManager;

      const saved = await service.recordDispensation(mockEm, {
        contractId: 'c-staff',
        contractPersonId: 'cp-staff',
        eventualityId: 'evt-1',
        inventoryMovementId: 'mov-1',
        createdByUserId: 'user-op',
        metadata: {
          clinicalReason: 'Dolor lumbar agudo en jornada',
          staffDepartment: 'Operaciones',
          staffRole: 'Coordinador',
          authorizerUserId: authorizerUuid,
        },
      });

      expect(saved.authorizerName).toBe('Luis Mendoza');
      expect(saved.clinicalReason).toBe('Dolor lumbar agudo en jornada');
      expect(saved.createdByUserId).toBe('user-op');
    });

    it('lanza EntityNotFoundException si el autorizador no existe', async () => {
      const mockEm = {
        getRepository: vi.fn().mockReturnValue({
          findOne: vi.fn().mockResolvedValue(null),
        }),
      } as unknown as EntityManager;

      await expect(
        service.recordDispensation(mockEm, {
          contractId: 'c-1',
          contractPersonId: 'cp-1',
          createdByUserId: 'user-op',
          metadata: {
            clinicalReason: 'Fiebre persistente',
            staffDepartment: 'APS',
            staffRole: 'Enfermería',
            authorizerUserId: authorizerUuid,
          },
        }),
      ).rejects.toThrow(EntityNotFoundException);
    });

    it('lanza InvalidDomainOperationException si el autorizador está inactivo', async () => {
      const mockEm = {
        getRepository: vi.fn().mockReturnValue({
          findOne: vi.fn().mockResolvedValue({
            id: authorizerUuid,
            email: 'inactive@sirca.com',
            isActive: false,
          }),
        }),
      } as unknown as EntityManager;

      await expect(
        service.recordDispensation(mockEm, {
          contractId: 'c-1',
          contractPersonId: 'cp-1',
          createdByUserId: 'user-op',
          metadata: {
            clinicalReason: 'Fiebre persistente',
            staffDepartment: 'APS',
            staffRole: 'Enfermería',
            authorizerUserId: authorizerUuid,
          },
        }),
      ).rejects.toThrow(InvalidDomainOperationException);
    });
  });

  describe('findPaginated', () => {
    it('aplica filtros de contractPersonId, departamento y rango de fechas', async () => {
      const qb = {
        leftJoinAndSelect: vi.fn().mockReturnThis(),
        andWhere: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        getManyAndCount: vi.fn().mockResolvedValue([[], 0]),
      };
      mockRecordRepo.createQueryBuilder.mockReturnValue(qb);

      const res = await service.findPaginated({
        page: 1,
        limit: 10,
        contractPersonId: 'cp-1',
        staffDepartment: 'APS',
        dateFrom: '2026-11-01',
        dateTo: '2026-11-30',
      });

      expect(qb.andWhere).toHaveBeenCalledWith('record.contractPersonId = :contractPersonId', {
        contractPersonId: 'cp-1',
      });
      expect(qb.andWhere).toHaveBeenCalledWith('record.staffDepartment ILIKE :staffDepartment', {
        staffDepartment: '%APS%',
      });
      expect(qb.andWhere).toHaveBeenCalledWith(
        'record.authorizedAt >= :dateFrom',
        expect.objectContaining({ dateFrom: expect.any(Date) }),
      );
      expect(qb.andWhere).toHaveBeenCalledWith(
        'record.authorizedAt <= :dateTo',
        expect.objectContaining({ dateTo: expect.any(Date) }),
      );
      expect(res.meta.totalItems).toBe(0);
    });
  });
});
