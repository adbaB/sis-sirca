import { describe, expect, it } from 'vitest';
import { InvalidDomainOperationException } from '../../common/exceptions/domain-exceptions';
import {
  assertFifoClaimAllowed,
  assertFifoPostponeAllowed,
  findNextEligibleWaitingPatient,
  resolveQueueSortTimestamp,
  sortWaitingQueueFifo,
  type FifoQueueCandidate,
} from './aps-queue-fifo.helper';

describe('aps-queue-fifo.helper', () => {
  const mkRow = (overrides: Partial<FifoQueueCandidate>): FifoQueueCandidate => ({
    id: 'evt-1',
    queueNumber: 'A-001',
    doctorId: null,
    calledAt: null,
    queueSortAt: null,
    admissionDate: new Date('2026-12-08T10:00:00Z'),
    createdAt: new Date('2026-12-08T10:00:00Z'),
    ...overrides,
  });

  it('uses queueSortAt before admissionDate and createdAt when resolving sort timestamp', () => {
    const withSort = mkRow({
      queueSortAt: new Date('2026-12-08T11:30:00Z'),
      admissionDate: new Date('2026-12-08T09:00:00Z'),
    });
    const withoutSort = mkRow({
      queueSortAt: null,
      admissionDate: new Date('2026-12-08T09:30:00Z'),
    });

    expect(resolveQueueSortTimestamp(withSort)).toBe(new Date('2026-12-08T11:30:00Z').getTime());
    expect(resolveQueueSortTimestamp(withoutSort)).toBe(new Date('2026-12-08T09:30:00Z').getTime());
  });

  it('sorts waiting rows strictly FIFO and finds the next eligible patient for the doctor', () => {
    const r1 = mkRow({
      id: 'evt-1',
      queueNumber: 'A-001',
      doctorId: 'other-doc',
      admissionDate: new Date('2026-12-08T09:00:00Z'),
    });
    const r2 = mkRow({
      id: 'evt-2',
      queueNumber: 'A-002',
      doctorId: null,
      admissionDate: new Date('2026-12-08T09:05:00Z'),
    });
    const r3 = mkRow({
      id: 'evt-3',
      queueNumber: 'A-003',
      doctorId: 'doc-1',
      admissionDate: new Date('2026-12-08T09:10:00Z'),
    });

    const sorted = sortWaitingQueueFifo([r3, r2, r1]);
    expect(sorted.map((r) => r.id)).toEqual(['evt-1', 'evt-2', 'evt-3']);

    // For doc-1, evt-1 is pre-assigned to other-doc, so evt-2 is #1 eligible
    expect(findNextEligibleWaitingPatient([r3, r2, r1], 'doc-1')?.id).toBe('evt-2');
  });

  it('rejects skipping #1 to claim #2, and allows continuing already-called patient', () => {
    const first = mkRow({
      id: 'evt-1',
      queueNumber: 'A-001',
      admissionDate: new Date('2026-12-08T09:00:00Z'),
    });
    const second = mkRow({
      id: 'evt-2',
      queueNumber: 'A-002',
      admissionDate: new Date('2026-12-08T09:05:00Z'),
    });
    const calledByMe = mkRow({
      id: 'evt-0',
      queueNumber: 'A-000',
      doctorId: 'doc-1',
      calledAt: new Date('2026-12-08T08:55:00Z'),
    });

    expect(() =>
      assertFifoClaimAllowed({
        target: second,
        waitingRows: [first, second],
        doctorId: 'doc-1',
      }),
    ).toThrow(InvalidDomainOperationException);

    expect(() =>
      assertFifoClaimAllowed({
        target: first,
        waitingRows: [first, second],
        doctorId: 'doc-1',
      }),
    ).not.toThrow();

    expect(() =>
      assertFifoClaimAllowed({
        target: calledByMe,
        waitingRows: [first, second],
        doctorId: 'doc-1',
      }),
    ).not.toThrow();
  });

  it('allows postponing only the #1 eligible waiting patient', () => {
    const first = mkRow({
      id: 'evt-1',
      queueNumber: 'A-001',
      admissionDate: new Date('2026-12-08T09:00:00Z'),
    });
    const second = mkRow({
      id: 'evt-2',
      queueNumber: 'A-002',
      admissionDate: new Date('2026-12-08T09:05:00Z'),
    });

    expect(() =>
      assertFifoPostponeAllowed({
        target: first,
        waitingRows: [first, second],
        doctorId: 'doc-1',
      }),
    ).not.toThrow();

    expect(() =>
      assertFifoPostponeAllowed({
        target: second,
        waitingRows: [first, second],
        doctorId: 'doc-1',
      }),
    ).toThrow(InvalidDomainOperationException);
  });
});
