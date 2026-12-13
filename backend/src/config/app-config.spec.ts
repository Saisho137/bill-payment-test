import { describe, expect, it } from '@jest/globals';

import { loadConfig } from './app-config';

const DATABASE_URL = 'postgresql://app:app@localhost:5433/bill_payment';
const SECRET = 'x'.repeat(32);
const GATEWAY = {
  PAYMENT_GATEWAY_BASE_URL: 'https://gateway.test/v1/',
  PAYMENT_GATEWAY_PUBLIC_KEY: 'pub_test',
  PAYMENT_GATEWAY_PRIVATE_KEY: 'prv_test',
  PAYMENT_GATEWAY_INTEGRITY_SECRET: 'integrity_test'
};
const PRODUCTION = {
  NODE_ENV: 'production',
  DATABASE_URL,
  ORIGIN_VERIFY_SECRET: SECRET,
  SESSION_SECRET: SECRET,
  ...GATEWAY
};

describe('loadConfig', () => {
  it('applies defaults for everything but the database and the gateway', () => {
    const config = loadConfig({ DATABASE_URL, ...GATEWAY });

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
        maxTrackedClients: 50_000,
        paymentPer10Minutes: 5,
        paymentPerEmailPer15Minutes: 5
      },
      paymentGateway: {
        baseUrl: 'https://gateway.test/v1',
        publicKey: 'pub_test',
        privateKey: 'prv_test',
        integritySecret: 'integrity_test'
      },
      fees: { baseFeeInCents: 350_000, deliveryFeeInCents: 900_000 },
      reconciler: { enabled: true, intervalMs: 15_000 }
    });
  });

  it('generates a random session secret per process outside production', () => {
    expect(loadConfig({ DATABASE_URL, ...GATEWAY }).session.secret).not.toBe(
      loadConfig({ DATABASE_URL, ...GATEWAY }).session.secret
    );
  });

  it('parses the development CORS origins', () => {
    expect(
      loadConfig({ DATABASE_URL, ...GATEWAY, CORS_ORIGINS: 'http://localhost:5173, https://a.b ,' })
        .corsOrigins
    ).toEqual(['http://localhost:5173', 'https://a.b']);
  });

  it('parses explicit values', () => {
    const config = loadConfig({
      ...PRODUCTION,
      PORT: '8080',
      LOG_LEVEL: 'warn',
      TRUST_PROXY_HOPS: '2',
      SESSION_TTL_MINUTES: '30',
      RATE_LIMIT_IP_PER_MINUTE: '100',
      RATE_LIMIT_SESSION_PER_MINUTE: '20',
      RATE_LIMIT_SESSION_ISSUE_PER_10_MINUTES: '3',
      RATE_LIMIT_MAX_TRACKED_CLIENTS: '1000',
      RATE_LIMIT_PAYMENT_PER_10_MINUTES: '2',
      RATE_LIMIT_PAYMENT_PER_EMAIL_15_MINUTES: '3',
      BASE_FEE_IN_CENTS: '0',
      DELIVERY_FEE_IN_CENTS: '500000',
      RECONCILER_ENABLED: 'false',
      RECONCILER_INTERVAL_MS: '5000'
    });

    expect(config).toMatchObject({
      nodeEnv: 'production',
      port: 8080,
      logLevel: 'warn',
      corsOrigins: [],
      originVerifySecret: SECRET,
      trustProxyHops: 2,
      session: { secret: SECRET, ttlMs: 30 * 60_000, cookieName: '__Host-sid', secureCookie: true },
      rateLimit: {
        ipPerMinute: 100,
        sessionPerMinute: 20,
        sessionIssuePer10Minutes: 3,
        maxTrackedClients: 1000,
        paymentPer10Minutes: 2,
        paymentPerEmailPer15Minutes: 3
      },
      fees: { baseFeeInCents: 0, deliveryFeeInCents: 500_000 },
      reconciler: { enabled: false, intervalMs: 5_000 }
    });
  });

  it('uses placeholders for the gateway and disables the reconciler in tests', () => {
    expect(loadConfig({ NODE_ENV: 'test', DATABASE_URL })).toMatchObject({
      paymentGateway: { baseUrl: 'http://payment-gateway.test' },
      reconciler: { enabled: false }
    });
  });

  it('can force the reconciler on in tests', () => {
    expect(
      loadConfig({ NODE_ENV: 'test', DATABASE_URL, RECONCILER_ENABLED: 'true' }).reconciler.enabled
    ).toBe(true);
  });

  it('fails fast with every invalid variable listed', () => {
    expect(() => loadConfig({ DATABASE_URL: 'mysql://nope', PORT: '70000', ...GATEWAY })).toThrow(
      /Invalid environment configuration: .*PORT.*DATABASE_URL: must be a postgresql/
    );
  });

  it('requires the gateway configuration outside tests', () => {
    expect(() => loadConfig({ DATABASE_URL })).toThrow(
      'PAYMENT_GATEWAY_BASE_URL: is required; PAYMENT_GATEWAY_PUBLIC_KEY: is required'
    );
  });

  it('requires both secrets in production', () => {
    expect(() => loadConfig({ NODE_ENV: 'production', DATABASE_URL, ...GATEWAY })).toThrow(
      'ORIGIN_VERIFY_SECRET: is required in production; SESSION_SECRET: is required in production'
    );
  });

  it('rejects cross-origin and plain-HTTP settings in production', () => {
    expect(() =>
      loadConfig({
        ...PRODUCTION,
        CORS_ORIGINS: 'https://evil.test',
        PAYMENT_GATEWAY_BASE_URL: 'http://gateway.test/v1/'
      })
    ).toThrow(
      'CORS_ORIGINS: must be empty in production (same origin); PAYMENT_GATEWAY_BASE_URL: must use https in production'
    );
  });

  it('rejects short secrets', () => {
    expect(() => loadConfig({ ...PRODUCTION, SESSION_SECRET: 'short' })).toThrow('SESSION_SECRET');
  });
});
