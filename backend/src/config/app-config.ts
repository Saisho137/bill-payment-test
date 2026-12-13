import { randomBytes } from 'node:crypto';

import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const GATEWAY_KEYS = [
  'PAYMENT_GATEWAY_BASE_URL',
  'PAYMENT_GATEWAY_PUBLIC_KEY',
  'PAYMENT_GATEWAY_PRIVATE_KEY',
  'PAYMENT_GATEWAY_INTEGRITY_SECRET'
] as const;

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    DATABASE_URL: z
      .string()
      .regex(/^postgres(ql)?:\/\//, 'must be a postgresql:// connection string'),
    CORS_ORIGINS: z.string().optional(),
    ORIGIN_VERIFY_SECRET: z.string().min(32).optional(),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
    SESSION_SECRET: z.string().min(32).optional(),
    SESSION_TTL_MINUTES: z.coerce.number().int().positive().default(120),
    RATE_LIMIT_IP_PER_MINUTE: z.coerce.number().int().positive().default(300),
    RATE_LIMIT_SESSION_PER_MINUTE: z.coerce.number().int().positive().default(60),
    RATE_LIMIT_SESSION_ISSUE_PER_10_MINUTES: z.coerce.number().int().positive().default(10),
    RATE_LIMIT_MAX_TRACKED_CLIENTS: z.coerce.number().int().positive().default(50_000),
    RATE_LIMIT_PAYMENT_PER_10_MINUTES: z.coerce.number().int().positive().default(5),
    RATE_LIMIT_PAYMENT_PER_EMAIL_15_MINUTES: z.coerce.number().int().positive().default(5),
    PAYMENT_GATEWAY_BASE_URL: z.url().optional(),
    PAYMENT_GATEWAY_PUBLIC_KEY: z.string().min(1).optional(),
    PAYMENT_GATEWAY_PRIVATE_KEY: z.string().min(1).optional(),
    PAYMENT_GATEWAY_INTEGRITY_SECRET: z.string().min(1).optional(),
    BASE_FEE_IN_CENTS: z.coerce.number().int().min(0).default(350_000),
    DELIVERY_FEE_IN_CENTS: z.coerce.number().int().min(0).default(900_000),
    RECONCILER_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => (value === undefined ? undefined : value === 'true')),
    RECONCILER_INTERVAL_MS: z.coerce.number().int().min(1000).default(15_000)
  })
  .superRefine((env, context) => {
    // Tests replace the gateway with a fake; every other environment talks to a real one
    if (env.NODE_ENV !== 'test') {
      for (const key of GATEWAY_KEYS) {
        if (env[key] === undefined) {
          context.addIssue({ code: 'custom', message: 'is required', path: [key] });
        }
      }
    }
    if (env.NODE_ENV !== 'production') {
      return;
    }
    for (const key of ['ORIGIN_VERIFY_SECRET', 'SESSION_SECRET'] as const) {
      if (env[key] === undefined) {
        context.addIssue({ code: 'custom', message: 'is required in production', path: [key] });
      }
    }
    // CloudFront serves the SPA and the API from one origin: production never needs CORS
    if (env.CORS_ORIGINS?.trim()) {
      context.addIssue({
        code: 'custom',
        message: 'must be empty in production (same origin)',
        path: ['CORS_ORIGINS']
      });
    }
    if (env.PAYMENT_GATEWAY_BASE_URL && !env.PAYMENT_GATEWAY_BASE_URL.startsWith('https://')) {
      context.addIssue({
        code: 'custom',
        message: 'must use https in production',
        path: ['PAYMENT_GATEWAY_BASE_URL']
      });
    }
  });

export interface AppConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly port: number;
  readonly logLevel: (typeof LOG_LEVELS)[number];
  readonly databaseUrl: string;
  readonly corsOrigins: readonly string[];
  readonly originVerifySecret: string | undefined;
  readonly trustProxyHops: number;
  readonly session: {
    /** Signs anonymous session tokens; random per process outside production */
    readonly secret: string;
    readonly ttlMs: number;
    /** `__Host-` prefix forces Secure, Path=/ and no Domain (production, behind HTTPS) */
    readonly cookieName: string;
    readonly secureCookie: boolean;
  };
  readonly rateLimit: {
    readonly ipPerMinute: number;
    readonly sessionPerMinute: number;
    readonly sessionIssuePer10Minutes: number;
    /** Upper bound of counters kept in memory (oldest are evicted first) */
    readonly maxTrackedClients: number;
    /** Payment attempts per anonymous session */
    readonly paymentPer10Minutes: number;
    /** Payment attempts per customer email, whatever the session or IP (card testing) */
    readonly paymentPerEmailPer15Minutes: number;
  };
  readonly paymentGateway: {
    readonly baseUrl: string;
    readonly publicKey: string;
    readonly privateKey: string;
    readonly integritySecret: string;
  };
  readonly fees: { readonly baseFeeInCents: number; readonly deliveryFeeInCents: number };
  readonly reconciler: { readonly enabled: boolean; readonly intervalMs: number };
}

export const APP_CONFIG = Symbol('AppConfig');

/** Fail fast: an invalid environment must stop the process at startup, not on the first request. */
export function loadConfig(env: NodeJS.ProcessEnv): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const value = parsed.data;
  const production = value.NODE_ENV === 'production';
  return {
    nodeEnv: value.NODE_ENV,
    port: value.PORT,
    logLevel: value.LOG_LEVEL,
    databaseUrl: value.DATABASE_URL,
    corsOrigins: (value.CORS_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    originVerifySecret: value.ORIGIN_VERIFY_SECRET,
    trustProxyHops: value.TRUST_PROXY_HOPS,
    session: {
      secret: value.SESSION_SECRET ?? randomBytes(32).toString('base64url'),
      ttlMs: value.SESSION_TTL_MINUTES * 60_000,
      cookieName: production ? '__Host-sid' : 'sid',
      secureCookie: production
    },
    rateLimit: {
      ipPerMinute: value.RATE_LIMIT_IP_PER_MINUTE,
      sessionPerMinute: value.RATE_LIMIT_SESSION_PER_MINUTE,
      sessionIssuePer10Minutes: value.RATE_LIMIT_SESSION_ISSUE_PER_10_MINUTES,
      maxTrackedClients: value.RATE_LIMIT_MAX_TRACKED_CLIENTS,
      paymentPer10Minutes: value.RATE_LIMIT_PAYMENT_PER_10_MINUTES,
      paymentPerEmailPer15Minutes: value.RATE_LIMIT_PAYMENT_PER_EMAIL_15_MINUTES
    },
    paymentGateway: {
      baseUrl: (value.PAYMENT_GATEWAY_BASE_URL ?? 'http://payment-gateway.test').replace(/\/$/, ''),
      publicKey: value.PAYMENT_GATEWAY_PUBLIC_KEY ?? 'test-public-key',
      privateKey: value.PAYMENT_GATEWAY_PRIVATE_KEY ?? 'test-private-key',
      integritySecret: value.PAYMENT_GATEWAY_INTEGRITY_SECRET ?? 'test-integrity-secret'
    },
    fees: {
      baseFeeInCents: value.BASE_FEE_IN_CENTS,
      deliveryFeeInCents: value.DELIVERY_FEE_IN_CENTS
    },
    reconciler: {
      enabled: value.RECONCILER_ENABLED ?? value.NODE_ENV !== 'test',
      intervalMs: value.RECONCILER_INTERVAL_MS
    }
  };
}
