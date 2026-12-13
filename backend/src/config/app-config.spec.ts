import { describe, expect, it } from '@jest/globals';

import { loadConfig } from './app-config';

const DATABASE_URL = 'postgresql://app:app@localhost:5433/bill_payment';
const SECRET = 'x'.repeat(32);
const PRODUCTION = {
  NODE_ENV: 'production',
  DATABASE_URL,
  ORIGIN_VERIFY_SECRET: SECRET,
  SESSION_SECRET: SECRET
};

describe('loadConfig', () => {
  it('applies defaults for everything but the database', () => {
    const config = loadConfig({ DATABASE_URL });

    expect(config).toEqual({
      nodeEnv: 'development',
      port: 3000,
      logLevel: 'info',
      databaseUrl: DATABASE_URL,
      corsOrigins: [],
      originVerifySecret: undefined,
      trustProxyHops: 1,
      session: {
        secret: expect.any(String),
        ttlMs: 120 * 60_000,
        cookieName: 'sid',
        secureCookie: false
      },
      rateLimit: {
        ipPerMinute: 300,
        sessionPerMinute: 60,
        sessionIssuePer10Minutes: 10,
        maxTrackedClients: 50_000
      }
    });
  });

  it('generates a random session secret per process outside production', () => {
    expect(loadConfig({ DATABASE_URL }).session.secret).not.toBe(
      loadConfig({ DATABASE_URL }).session.secret
    );
  });

  it('parses explicit values', () => {
    const config = loadConfig({
      ...PRODUCTION,
      PORT: '8080',
      LOG_LEVEL: 'warn',
      CORS_ORIGINS: 'http://localhost:5173, https://example.org ,',
      TRUST_PROXY_HOPS: '2',
      SESSION_TTL_MINUTES: '30',
      RATE_LIMIT_IP_PER_MINUTE: '100',
      RATE_LIMIT_SESSION_PER_MINUTE: '20',
      RATE_LIMIT_SESSION_ISSUE_PER_10_MINUTES: '3',
      RATE_LIMIT_MAX_TRACKED_CLIENTS: '1000'
    });

    expect(config).toMatchObject({
      nodeEnv: 'production',
      port: 8080,
      logLevel: 'warn',
      corsOrigins: ['http://localhost:5173', 'https://example.org'],
      originVerifySecret: SECRET,
      trustProxyHops: 2,
      session: { secret: SECRET, ttlMs: 30 * 60_000, cookieName: '__Host-sid', secureCookie: true },
      rateLimit: {
        ipPerMinute: 100,
        sessionPerMinute: 20,
        sessionIssuePer10Minutes: 3,
        maxTrackedClients: 1000
      }
    });
  });

  it('fails fast with every invalid variable listed', () => {
    expect(() => loadConfig({ DATABASE_URL: 'mysql://nope', PORT: '70000' })).toThrow(
      /Invalid environment configuration: .*PORT.*DATABASE_URL: must be a postgresql/
    );
  });

  it('requires both secrets in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL })).toThrow(
      'ORIGIN_VERIFY_SECRET: is required in production; SESSION_SECRET: is required in production'
    );
  });

  it('rejects short secrets', () => {
    expect(() => loadConfig({ ...PRODUCTION, SESSION_SECRET: 'short' })).toThrow('SESSION_SECRET');
  });
});
