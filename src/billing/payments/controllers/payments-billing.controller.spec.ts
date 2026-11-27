import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { PaymentBillingController } from './payments-billing.controller';
import { PaymentService } from '../services/payment.service';
import { SurplusService } from '../services/surplus.service';
import { ReceiptAnalysisService } from '../services/receipt-analysis.service';
import { SurplusStatus } from '../entities/surplus.entity';
import { PERMISSIONS_KEY } from '../../../auth/decorators';

describe('PaymentBillingController', () => {
  let controller: PaymentBillingController;

  const mockPaymentService = {
    createPayment: jest.fn(),
    findPayments: jest.fn(),
    countPendingPayments: jest.fn(),
    approvePayment: jest.fn(),
    rejectPayment: jest.fn(),
    updatePaymentDate: jest.fn(),
  };

  const mockSurplusService = {
    updateSurplusStatus: jest.fn(),
  };

  const mockReceiptAnalysisService = {
    analyzeReceipt: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PaymentBillingController],
      providers: [
        { provide: PaymentService, useValue: mockPaymentService },
        { provide: SurplusService, useValue: mockSurplusService },
        { provide: ReceiptAnalysisService, useValue: mockReceiptAnalysisService },
      ],
    }).compile();

    controller = module.get<PaymentBillingController>(PaymentBillingController);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('RBAC permissions hardening', () => {
    it('restricts approvePayment to approve:payments and update:payments (without create permissions)', () => {
      const perms = Reflect.getMetadata(
        PERMISSIONS_KEY,
        PaymentBillingController.prototype.approvePayment,
      );
      expect(perms).toEqual(['approve:payments', 'update:payments']);
      expect(perms).not.toContain('create:advisor-payments');
      expect(perms).not.toContain('create:payments');
    });

    it('restricts rejectPayment to reject:payments and update:payments (without create permissions)', () => {
      const perms = Reflect.getMetadata(
        PERMISSIONS_KEY,
        PaymentBillingController.prototype.rejectPayment,
      );
      expect(perms).toEqual(['reject:payments', 'update:payments']);
      expect(perms).not.toContain('create:advisor-payments');
      expect(perms).not.toContain('create:payments');
    });

    it('restricts updatePaymentDate to update:payments (without create permissions)', () => {
      const perms = Reflect.getMetadata(
        PERMISSIONS_KEY,
        PaymentBillingController.prototype.updatePaymentDate,
      );
      expect(perms).toEqual(['update:payments']);
      expect(perms).not.toContain('create:advisor-payments');
      expect(perms).not.toContain('create:payments');
    });
  });

  describe('payment state actions', () => {
    it('delegates approvePayment to PaymentService', async () => {
      mockPaymentService.approvePayment.mockResolvedValue({ id: 'p-1', status: 'COMPLETED' });
      const result = await controller.approvePayment('p-1');
      expect(mockPaymentService.approvePayment).toHaveBeenCalledWith('p-1');
      expect(result).toEqual({ id: 'p-1', status: 'COMPLETED' });
    });

    it('delegates rejectPayment to PaymentService with reason', async () => {
      mockPaymentService.rejectPayment.mockResolvedValue({ id: 'p-1', status: 'REJECTED' });
      const result = await controller.rejectPayment('p-1', { reason: 'Referencia inválida' });
      expect(mockPaymentService.rejectPayment).toHaveBeenCalledWith('p-1', 'Referencia inválida');
      expect(result).toEqual({ id: 'p-1', status: 'REJECTED' });
    });

    it('delegates updatePaymentDate to PaymentService', async () => {
      mockPaymentService.updatePaymentDate.mockResolvedValue({ id: 'p-1' });
      await controller.updatePaymentDate('p-1', { paymentDate: '2026-11-27' });
      expect(mockPaymentService.updatePaymentDate).toHaveBeenCalledWith('p-1', '2026-11-27');
    });
  });

  describe('updateSurplusStatus', () => {
    it('should delegate updateSurplusStatus to SurplusService', async () => {
      const mockResult = { id: 's-1', status: SurplusStatus.REFUNDED };
      mockSurplusService.updateSurplusStatus.mockResolvedValue(mockResult);

      const dto = { status: SurplusStatus.REFUNDED, reason: 'Test reason' };
      const result = await controller.updateSurplusStatus('s-1', dto);

      expect(mockSurplusService.updateSurplusStatus).toHaveBeenCalledWith('s-1', dto);
      expect(result).toEqual(mockResult);
    });
  });

  describe('analyzeReceipt', () => {
    it('should delegate analyzeReceipt to ReceiptAnalysisService', async () => {
      const mockFile = { buffer: Buffer.from('test') } as Express.Multer.File;
      const mockResult = {
        referenceNumber: '123456',
        amount: null,
        amountBs: 500,
        paymentDate: '2026-07-22',
        operationDate: '2026-07-22',
        paymentMethod: 'PAGO_MOVIL',
        bank: 'Mercantil',
        url: 'http://s3/test.jpg',
        rawOcr: {},
      };
      mockReceiptAnalysisService.analyzeReceipt.mockResolvedValue(mockResult);

      const result = await controller.analyzeReceipt(mockFile);

      expect(mockReceiptAnalysisService.analyzeReceipt).toHaveBeenCalledWith(mockFile);
      expect(result).toEqual(mockResult);
    });
  });
});
