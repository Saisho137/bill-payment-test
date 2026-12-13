import { describe, expect, it } from '@jest/globals';

import { SessionTokenService } from './session-token.service';

const SECRET = 'k'.repeat(32);
const TTL = 60 * 60_000;
const NOW = Date.parse('2026-12-13T10:00:00Z');

const serviceAt = (now: number, secret = SECRET) => new SessionTokenService(secret, TTL, () => now);

describe('SessionTokenService', () => {
  it('issues tokens that verify until they expire', () => {
    const { token, session } = serviceAt(NOW).issue();

    expect(session.expiresAt.toISOString()).toBe('2026-12-13T11:00:00.000Z');
    expect(serviceAt(NOW + TTL - 1000).verify(token)).toEqual(session);
    expect(serviceAt(NOW + TTL).verify(token)).toBeNull();
  });

  it('issues a different random id every time', () => {
    const service = serviceAt(NOW);

    expect(service.issue().session.id).not.toBe(service.issue().session.id);
  });

  it('rejects tampered tokens', () => {
    const { token } = serviceAt(NOW).issue();
    const [id, , signature] = token.split('.');
    const extended = `${id}.${Math.floor((NOW + 10 * TTL) / 1000)}.${signature}`;

    expect(serviceAt(NOW).verify(extended)).toBeNull();
    expect(serviceAt(NOW).verify(`${token.slice(0, -2)}xx`)).toBeNull();
  });

  it('rejects tokens signed with another secret', () => {
    const { token } = serviceAt(NOW, 'other-secret-'.padEnd(32, 'z')).issue();

    expect(serviceAt(NOW).verify(token)).toBeNull();
  });

  it.each([undefined, '', 'a.b', 'a.b.c.d', 'id.notanumber.sig', 'id.123.short'])(
    'rejects malformed token %p',
    (token) => {
      expect(serviceAt(NOW).verify(token)).toBeNull();
    }
  );

  it('fingerprints deterministically per secret', () => {
    expect(serviceAt(NOW).fingerprint('203.0.113.7')).toBe(
      serviceAt(NOW).fingerprint('203.0.113.7')
    );
    expect(serviceAt(NOW).fingerprint('203.0.113.7')).not.toBe(
      serviceAt(NOW, 'z'.repeat(32)).fingerprint('203.0.113.7')
    );
    expect(serviceAt(NOW).fingerprint('203.0.113.7')).not.toContain('203');
  });

  it('works with the real clock by default', () => {
    const service = new SessionTokenService(SECRET, TTL);

    expect(service.verify(service.issue().token)).not.toBeNull();
  });
});
