import { randomBytes } from 'node:crypto';

import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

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
    RATE_LIMIT_MAX_TRACKED_CLIENTS: z.coerce.number().int().positive().default(50_000)
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== 'production') {
      return;
    }
    for (const key of ['ORIGIN_VERIFY_SECRET', 'SESSION_SECRET'] as const) {
      if (env[key] === undefined) {
        context.addIssue({ code: 'custom', message: 'is required in production', path: [key] });
      }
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
  };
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
      maxTrackedClients: value.RATE_LIMIT_MAX_TRACKED_CLIENTS
    }
  };
}
