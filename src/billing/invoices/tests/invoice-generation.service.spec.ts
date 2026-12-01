import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { InvalidDomainOperationException } from '../../../common/exceptions/domain-exceptions';
import { DataSource, QueryRunner } from 'typeorm';
import { InvoiceGenerationService } from '../services/invoice-generation.service';
import { Invoice, InvoiceStatus } from '../entities/invoice.entity';
import { Contract, ContractStatus } from '../../../contracts/entities/contract.entity';
import { INVOICE_CREATED } from '../events/invoice.events';
import { PersonStatus } from '../../../persons/entities/person.entity';
import { InvoiceLine } from '../entities/invoice-line.entity';
import { InvoiceLineCategory } from '../enums/invoice-line-category.enum';
import { requestContextStorage } from '../../../common/context/request-context';

// ─── Helpers ───────────────────────────────────────────────────────────────────

function makeContract(overrides: Record<string, unknown> = {}): Contract {
  return {
    id: 'contract-1',
    status: ContractStatus.ACTIVE,
    cutoffDay: 5,
    retentionPercentage: 0,
    contractPersons: [
      {
        role: 'AFILIADO',
        person: {
          id: 'person-1',
          name: 'Juan Pérez',
          status: PersonStatus.ACTIVE,
          plan: { id: 'plan-1', name: 'Plan Básico', amount: 50 },
        },
      },
    ],
    ...overrides,
  } as unknown as Contract;
}

interface MockQueryRunner {
  isTransactionActive: boolean;
  connect: jest.Mock;
  startTransaction: jest.Mock;
  commitTransaction: jest.Mock;
  rollbackTransaction: jest.Mock;
  release: jest.Mock;
  manager: {
    getRepository: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
}

async function withContext<T>(mockQr: unknown, fn: () => Promise<T>): Promise<T> {
  return requestContextStorage.run(
    { queryRunner: mockQr as unknown as QueryRunner, requestId: 'test-gen', startTime: Date.now() },
    fn,
  );
}

// ─── Tests ─────────────────────────────────────────────────────────────────────

describe('InvoiceGenerationService', () => {
  let service: InvoiceGenerationService;
  let invoiceRepo: { findOne: jest.Mock; create: jest.Mock; save: jest.Mock };
  let contractRepo: { findOne: jest.Mock };
  let eventEmitter: jest.Mocked<EventEmitter2>;
  let mockQr: MockQueryRunner;

  beforeEach(async () => {
    const savedInvoice = {
      id: 'inv-1',
      status: InvoiceStatus.PENDING,
      billingMonth: '2025-02',
    } as Invoice;

    const mockInvoiceRepo = {
      findOne: jest.fn(),
      create: jest.fn().mockReturnValue(savedInvoice),
      save: jest.fn().mockResolvedValue(savedInvoice),
    };

    const mockContractRepo = {
      findOne: jest.fn(),
    };

    const mockEventEmitter = {
      emit: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InvoiceGenerationService,
        {
          provide: getRepositoryToken(Invoice),
          useValue: mockInvoiceRepo,
        },
        {
          provide: getRepositoryToken(Contract),
          useValue: mockContractRepo,
        },
        {
          provide: DataSource,
          useValue: {
            createQueryRunner: jest.fn().mockReturnValue({
              connect: jest.fn(),
              startTransaction: jest.fn(),
              commitTransaction: jest.fn(),
              rollbackTransaction: jest.fn(),
              release: jest.fn(),
              manager: {
                getRepository: jest.fn(),
                create: jest.fn(),
                save: jest.fn(),
              },
            }),
          },
        },
        {
          provide: EventEmitter2,
          useValue: mockEventEmitter,
        },
      ],
    }).compile();

    service = module.get<InvoiceGenerationService>(InvoiceGenerationService);
    invoiceRepo = module.get(getRepositoryToken(Invoice));
    contractRepo = module.get(getRepositoryToken(Contract));
    eventEmitter = module.get(EventEmitter2) as jest.Mocked<EventEmitter2>;

    // QR mock que simula la transacción
    mockQr = {
      isTransactionActive: false,
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockImplementation(() => {
        mockQr.isTransactionActive = true;
        return Promise.resolve();
      }),
      commitTransaction: jest.fn().mockImplementation(() => {
        mockQr.isTransactionActive = false;
        return Promise.resolve();
      }),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager: {
        getRepository: jest.fn().mockImplementation((entity: { name?: string }) => {
          const name = entity?.name ?? String(entity);
          if (name === 'Invoice') return invoiceRepo;
          if (name === 'Contract') return contractRepo;
          return { findOne: jest.fn(), create: jest.fn(), save: jest.fn() };
        }),
        create: jest.fn().mockReturnValue({}),
        save: jest.fn().mockResolvedValue({}),
      },
    };
  });

  // ─── Validaciones (pre-QR — no necesitan contexto ALS) ───────────────────────

  describe('validaciones de entrada', () => {
    it('lanza NotFoundException si el contrato no existe', async () => {
      contractRepo.findOne.mockResolvedValue(null);

      await expect(service.generateInvoiceForContract('contract-not-found')).rejects.toThrow(
        NotFoundException,
      );
    });

    it('lanza InvalidDomainOperationException si el contrato es de personal interno SIRCA', async () => {
      contractRepo.findOne.mockResolvedValue(makeContract({ isInternalStaff: true }));

      await expect(service.generateInvoiceForContract('contract-1')).rejects.toThrow(
        InvalidDomainOperationException,
      );
    });

    it('lanza BadRequestException si el contrato no está activo', async () => {
      contractRepo.findOne.mockResolvedValue(makeContract({ status: ContractStatus.INACTIVE }));

      await expect(service.generateInvoiceForContract('contract-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('lanza BadRequestException si ya existe factura para ese mes', async () => {
      contractRepo.findOne.mockResolvedValue(makeContract());
      invoiceRepo.findOne.mockResolvedValue({ id: 'existing-inv' } as Invoice);

      await expect(service.generateInvoiceForContract('contract-1', '2025-02')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('lanza BadRequestException si no hay afiliados activos', async () => {
      contractRepo.findOne.mockResolvedValue(makeContract({ contractPersons: [] }));
      invoiceRepo.findOne.mockResolvedValue(null);

      await expect(service.generateInvoiceForContract('contract-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('lanza BadRequestException si un afiliado no tiene plan', async () => {
      contractRepo.findOne.mockResolvedValue(
        makeContract({
          contractPersons: [
            {
              role: 'AFILIADO',
              person: {
                id: 'p1',
                name: 'Sin Plan',
                status: PersonStatus.ACTIVE,
                plan: null,
              },
            },
          ],
        }),
      );
      invoiceRepo.findOne.mockResolvedValue(null);

      await expect(service.generateInvoiceForContract('contract-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('permite generar factura si el contrato está SUSPENDED', async () => {
      contractRepo.findOne.mockResolvedValue(makeContract({ status: ContractStatus.SUSPENDED }));
      invoiceRepo.findOne.mockResolvedValue(null);

      await expect(
        withContext(mockQr, () => service.generateInvoiceForContract('contract-1', '2026-09')),
      ).resolves.toBeDefined();
    });

    it('calcula la fecha de vencimiento según el cutoffDay del contrato', async () => {
      contractRepo.findOne.mockResolvedValue(makeContract({ cutoffDay: 15 }));
      invoiceRepo.findOne.mockResolvedValue(null);

      await withContext(mockQr, () => service.generateInvoiceForContract('contract-1', '2026-09'));

      expect(invoiceRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          billingMonth: '2026-09',
          dueDate: expect.any(Date),
        }),
      );
    });
  });

  // ─── Flujo feliz (necesita contexto ALS para getQueryRunner()) ────────────────

  describe('emisión de evento invoice.created', () => {
    it('emite el evento INVOICE_CREATED tras el commit', async () => {
      const contract = makeContract();
      const savedInvoice = { id: 'inv-1', status: InvoiceStatus.PENDING } as Invoice;

      contractRepo.findOne.mockResolvedValue(contract);
      invoiceRepo.findOne.mockResolvedValueOnce(null); // sin factura previa
      invoiceRepo.create.mockReturnValue(savedInvoice);
      invoiceRepo.save.mockResolvedValue(savedInvoice);
      // Reload post-commit con relaciones
      invoiceRepo.findOne.mockResolvedValueOnce({ ...savedInvoice, lines: [], payments: [] });

      await withContext(mockQr, () => service.generateInvoiceForContract('contract-1', '2025-02'));

      // Esperar a que se procese el setImmediate() post-commit
      await new Promise((resolve) => setImmediate(resolve));

      expect(eventEmitter.emit).toHaveBeenCalledWith(
        INVOICE_CREATED,
        expect.objectContaining({
          invoiceId: savedInvoice.id,
          contractId: contract.id,
        }),
      );
    });
  });

  describe('generación de líneas según isAffiliation', () => {
    it('genera factura mensual regular con MENSUALIDAD, isProjectable=true y baseAmount=totalAmount', async () => {
      const contract = makeContract();
      const savedInvoice = { id: 'inv-1', status: InvoiceStatus.PENDING } as Invoice;

      contractRepo.findOne.mockResolvedValue(contract);
      invoiceRepo.findOne.mockResolvedValueOnce(null);
      invoiceRepo.create.mockReturnValue(savedInvoice);
      invoiceRepo.save.mockResolvedValue(savedInvoice);
      invoiceRepo.findOne.mockResolvedValueOnce({ ...savedInvoice, lines: [], payments: [] });

      await withContext(mockQr, () =>
        service.generateInvoiceForContract('contract-1', '2025-02', false),
      );

      expect(invoiceRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          baseAmount: 50,
          totalAmount: 50,
        }),
      );

      expect(mockQr.manager.create).toHaveBeenCalledWith(
        InvoiceLine,
        expect.objectContaining({
          category: InvoiceLineCategory.MENSUALIDAD,
          isProjectable: true,
          amount: 50,
        }),
      );
    });

    it('genera factura de afiliación con INCLUSION, isProjectable=false y baseAmount=0', async () => {
      const contract = makeContract();
      const savedInvoice = { id: 'inv-1', status: InvoiceStatus.PENDING } as Invoice;

      contractRepo.findOne.mockResolvedValue(contract);
      invoiceRepo.findOne.mockResolvedValueOnce(null);
      invoiceRepo.create.mockReturnValue(savedInvoice);
      invoiceRepo.save.mockResolvedValue(savedInvoice);
      invoiceRepo.findOne.mockResolvedValueOnce({ ...savedInvoice, lines: [], payments: [] });

      await withContext(mockQr, () =>
        service.generateInvoiceForContract('contract-1', '2025-02', true),
      );

      expect(invoiceRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          baseAmount: 0,
          totalAmount: 50,
        }),
      );

      expect(mockQr.manager.create).toHaveBeenCalledWith(
        InvoiceLine,
        expect.objectContaining({
          category: InvoiceLineCategory.INCLUSION,
          isProjectable: false,
          amount: 50,
        }),
      );
    });

    it('genera factura de afiliación con línea SUSCRIPCION cuando advisorCommission > 0', async () => {
      const contract = makeContract({ advisorCommission: 25 });
      const savedInvoice = { id: 'inv-1', status: InvoiceStatus.PENDING } as Invoice;

      contractRepo.findOne.mockResolvedValue(contract);
      invoiceRepo.findOne.mockResolvedValueOnce(null);
      invoiceRepo.create.mockReturnValue(savedInvoice);
      invoiceRepo.save.mockResolvedValue(savedInvoice);
      invoiceRepo.findOne.mockResolvedValueOnce({ ...savedInvoice, lines: [], payments: [] });

      await withContext(mockQr, () =>
        service.generateInvoiceForContract('contract-1', '2025-02', true),
      );

      expect(invoiceRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          baseAmount: 0,
          totalAmount: 75, // 50 (plan) + 25 (suscripción/comisión)
        }),
      );

      expect(mockQr.manager.create).toHaveBeenCalledWith(
        InvoiceLine,
        expect.objectContaining({
          category: InvoiceLineCategory.INCLUSION,
          isProjectable: false,
          amount: 50,
        }),
      );

      expect(mockQr.manager.create).toHaveBeenCalledWith(
        InvoiceLine,
        expect.objectContaining({
          category: InvoiceLineCategory.SUSCRIPCION,
          description: 'Cuota de suscripción',
          isProjectable: false,
          amount: 25,
          person: null,
          plan: null,
        }),
      );

      expect(mockQr.manager.save).toHaveBeenCalledWith(
        expect.arrayContaining([expect.anything(), expect.anything()]),
      );
    });

    it('no genera línea SUSCRIPCION en factura mensual regular aunque el contrato tenga advisorCommission', async () => {
      const contract = makeContract({ advisorCommission: 25 });
      const savedInvoice = { id: 'inv-1', status: InvoiceStatus.PENDING } as Invoice;

      contractRepo.findOne.mockResolvedValue(contract);
      invoiceRepo.findOne.mockResolvedValueOnce(null);
      invoiceRepo.create.mockReturnValue(savedInvoice);
      invoiceRepo.save.mockResolvedValue(savedInvoice);
      invoiceRepo.findOne.mockResolvedValueOnce({ ...savedInvoice, lines: [], payments: [] });

      await withContext(mockQr, () =>
        service.generateInvoiceForContract('contract-1', '2025-02', false),
      );

      expect(invoiceRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          baseAmount: 50,
          totalAmount: 50, // no debe incluir los 25 en factura mensual
        }),
      );

      expect(mockQr.manager.create).not.toHaveBeenCalledWith(
        InvoiceLine,
        expect.objectContaining({
          category: InvoiceLineCategory.SUSCRIPCION,
        }),
      );
    });

    it('lanza BadRequestException si advisorCommission es negativo en afiliación', async () => {
      const contract = makeContract({ advisorCommission: -10 });

      contractRepo.findOne.mockResolvedValue(contract);
      invoiceRepo.findOne.mockResolvedValueOnce(null);

      await expect(
        withContext(mockQr, () =>
          service.generateInvoiceForContract('contract-1', '2025-02', true),
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
