import { extractClientIp, extractUserAgent, sanitizeHttpPath } from './audit-client-info.helper';

describe('audit-client-info.helper', () => {
  it('extracts the first client IP from x-forwarded-for and normalizes IPv4-mapped IPv6', () => {
    expect(
      extractClientIp({ 'x-forwarded-for': '::ffff:190.74.12.5, 10.0.0.1' }, '127.0.0.1'),
    ).toBe('190.74.12.5');
    expect(extractClientIp({ 'x-real-ip': '192.168.1.25' })).toBe('192.168.1.25');
    expect(extractClientIp({}, '::ffff:127.0.0.1')).toBe('127.0.0.1');
    expect(extractClientIp({})).toBeNull();
  });

  it('truncates user-agent and strips query params from http path', () => {
    const longUa = 'Mozilla/5.0 ' + 'x'.repeat(350);
    expect(extractUserAgent({ 'user-agent': longUa })?.length).toBe(300);
    expect(sanitizeHttpPath('/billing/payments/123/approve?token=secret')).toBe(
      '/billing/payments/123/approve',
    );
  });
});
