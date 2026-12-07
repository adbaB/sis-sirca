import { describe, expect, it } from 'vitest';
import { Eventuality, EventualityType } from '../entities/eventuality.entity';
import {
  buildEventualityApprovalBroadcastMessage,
  deduplicateNotificationPhones,
  extractWhatsappActorPhone,
} from './eventuality-notification.helper';

describe('eventuality-notification.helper', () => {
  it('extracts normalized phone from WHATSAPP: userId prefix', () => {
    expect(extractWhatsappActorPhone('WHATSAPP:584141234567')).toBe('584141234567');
    expect(extractWhatsappActorPhone('WHATSAPP:04141234567')).toBe('584141234567');
    expect(extractWhatsappActorPhone('admin-user-uuid')).toBeUndefined();
    expect(extractWhatsappActorPhone(undefined)).toBeUndefined();
  });

  it('deduplicates equivalent phone formats and excludes acting WhatsApp coordinator', () => {
    const phones = ['04141234567', '+58 414-1234567', '584141234567', '04249876543', 'invalid'];

    expect(deduplicateNotificationPhones(phones)).toEqual(['584141234567', '584249876543']);
    expect(deduplicateNotificationPhones(phones, '584141234567')).toEqual(['584249876543']);
  });

  it('formats approval broadcast message using readable eventuality type label', () => {
    const msg = buildEventualityApprovalBroadcastMessage({
      claimNumber: '1042',
      type: EventualityType.APS,
      clinicName: 'Sede SIRCA',
      reservedCoverageAmount: 45,
      approvedBy: 'WHATSAPP:584141234567',
      person: { name: 'María Gómez' },
    } as unknown as Eventuality);

    expect(msg).toContain('Atención Primaria (APS)');
    expect(msg).toContain('1042');
    expect(msg).toContain('$45.00');
  });
});
