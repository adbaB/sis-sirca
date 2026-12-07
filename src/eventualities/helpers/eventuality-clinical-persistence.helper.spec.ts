import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import { Eventuality, EventualityStatus } from '../entities/eventuality.entity';
import {
  assertReportEditAllowed,
  isClinicalReportEditable,
} from './eventuality-clinical-persistence.helper';

describe('eventuality-clinical-persistence.helper', () => {
  const editableStatuses = [
    EventualityStatus.CLINIC_PROCESS,
    EventualityStatus.DOCTOR_QUEUE,
    EventualityStatus.SCHEDULED,
    EventualityStatus.WAITING_INVOICE,
    EventualityStatus.UNDER_ADMIN_REVIEW,
  ];

  const lockedStatuses = [
    EventualityStatus.PENDING_APPROVAL,
    EventualityStatus.CLOSED,
    EventualityStatus.REJECTED,
    EventualityStatus.CANCELLED,
  ];

  it('allows editing clinical reports only in active/non-final statuses', () => {
    for (const status of editableStatuses) {
      expect(isClinicalReportEditable(status)).toBe(true);
      expect(() => assertReportEditAllowed({ status } as Eventuality)).not.toThrow();
    }
  });

  it('blocks editing clinical reports on REJECTED, CLOSED, CANCELLED, and PENDING_APPROVAL', () => {
    for (const status of lockedStatuses) {
      expect(isClinicalReportEditable(status)).toBe(false);
      expect(() => assertReportEditAllowed({ status } as Eventuality)).toThrow(
        InvalidDomainOperationException,
      );
    }
  });
});
