import { Injectable } from '@nestjs/common';
import { DataSource, type EntitySubscriberInterface, type InsertEvent } from 'typeorm';
import { Payment, PaymentOrigin } from '../../billing/payments/entities/payment.entity';
import { AUDIT_MODULES } from '../interfaces/audit-log.interface';
import { AuditWriterService } from '../services/audit-writer.service';

@Injectable()
export class ChatbotPaymentAuditListener implements EntitySubscriberInterface<Payment> {
  constructor(
    private readonly dataSource: DataSource,
    private readonly auditWriter: AuditWriterService,
  ) {
    if (Array.isArray(this.dataSource.subscribers)) {
      this.dataSource.subscribers.push(this);
    }
  }

  listenTo() {
    return Payment;
  }

  afterInsert(event: InsertEvent<Payment>): void {
    const entity = event.entity;
    if (!entity || entity.origin !== PaymentOrigin.BOT) {
      return;
    }

    const entityCode = entity.referenceNumber ? `Ref. ${entity.referenceNumber}` : null;
    const amountLabel =
      typeof entity.amount === 'number' && entity.amount > 0
        ? ` por $${entity.amount.toFixed(2)}`
        : '';

    setImmediate(() => {
      void this.auditWriter.recordSystemEvent({
        actorType: 'CHATBOT',
        actorDisplayName: 'Chatbot WhatsApp',
        actorRole: 'bot',
        module: AUDIT_MODULES.PAYMENTS,
        action: 'PAYMENT_CREATE_BOT',
        actionLabel: 'Pago reportado vía Chatbot',
        entityType: 'Payment',
        entityId: entity.id ?? null,
        entityCode,
        summary: `Pago reportado vía Chatbot WhatsApp${entityCode ? ` (${entityCode})` : ''}${amountLabel}`,
        status: 'SUCCESS',
        metadata: {
          origin: entity.origin,
          paymentMethod: entity.paymentMethod,
          amount: entity.amount,
          amountBs: entity.amountBs,
          referenceNumber: entity.referenceNumber,
        },
      });
    });
  }
}
