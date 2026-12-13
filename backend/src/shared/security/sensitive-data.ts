/**
 * Cross-cutting scrubbing of personal data (PII), secrets and technical details.
 * Pure functions without dependencies: any layer can call them (logs, error responses,
 * API payloads), and the logger applies them to every entry.
 */

export const REDACTED = '[REDACTED]';

/** Keys compared case-insensitively, ignoring `-` and `_` */
const SENSITIVE_KEYS = new Set([
  'authorization',
  'cookie',
  'setcookie',
  'xoriginverify',
  'apikey',
  'password',
  'secret',
  'signature',
  'cardnumber',
  'pan',
  'cvc',
  'cvv',
  'cardholder',
  'expmonth',
  'expyear',
  'email',
  'customeremail',
  'phone',
  'phonenumber',
  'legalid',
  'document',
  'fullname',
  'recipientname',
  'address',
  'addressline',
  'ip'
]);

const SENSITIVE_SUFFIXES = ['token', 'secret', 'password', 'email', 'phone'];

const TEXT_PATTERNS: readonly (readonly [RegExp, string])[] = [
  // Bearer credentials and gateway keys
  [/\bBearer\s+[\w.~+/=-]+/gi, `Bearer ${REDACTED}`],
  [/\b(pub|prv|pk|sk)_[\w-]{8,}/gi, '[KEY]'],
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[EMAIL]'],
  // 13 to 19 digits, optionally grouped by spaces or dashes: card numbers
  [/\b\d(?:[ -]?\d){12,18}\b/g, '[PAN]'],
  // Connection strings carry credentials
  [/\b(postgres(ql)?|mysql|redis|mongodb(\+srv)?):\/\/[^\s'"]+/gi, '[CONNECTION_STRING]']
];

const MAX_DEPTH = 8;

export interface SanitizeOptions {
  /** Stack traces expose file paths and library versions: only for local debugging */
  readonly includeStack?: boolean;
}

export interface SanitizedError {
  readonly type: string;
  readonly message: string;
  readonly code?: string;
  readonly stack?: string;
  readonly cause?: SanitizedError | string;
}

const normalizeKey = (key: string): string => key.toLowerCase().replace(/[-_]/g, '');

export function isSensitiveKey(key: string): boolean {
  const normalized = normalizeKey(key);
  return (
    SENSITIVE_KEYS.has(normalized) ||
    SENSITIVE_SUFFIXES.some((suffix) => normalized.endsWith(suffix))
  );
}

/** Removes PII and secrets embedded in free text (error messages, URLs, logs) */
export function scrubText(text: string): string {
  return TEXT_PATTERNS.reduce(
    (result, [pattern, replacement]) => result.replace(pattern, replacement),
    text
  );
}

export function sanitizeError(
  error: unknown,
  options: SanitizeOptions = {},
  depth = 0
): SanitizedError | string {
  if (!(error instanceof Error)) {
    return typeof error === 'string' ? scrubText(error) : '[non-error value]';
  }
  const { code } = error as { code?: unknown };
  return {
    type: error.name,
    message: scrubText(error.message),
    ...(typeof code === 'string' ? { code } : {}),
    ...(options.includeStack && error.stack ? { stack: scrubText(error.stack) } : {}),
    ...(error.cause !== undefined && depth < MAX_DEPTH
      ? { cause: sanitizeError(error.cause, options, depth + 1) }
      : {})
  };
}

function sanitizeValue(
  value: unknown,
  options: SanitizeOptions,
  depth: number,
  seen: WeakSet<object>
): unknown {
  if (typeof value === 'string') {
    return scrubText(value);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Error) {
    return sanitizeError(value, options);
  }
  if (value instanceof Date) {
    return value;
  }
  if (depth >= MAX_DEPTH) {
    return '[MAX_DEPTH]';
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, options, depth + 1, seen));
  }
  if (ArrayBuffer.isView(value)) {
    return '[BINARY]';
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      isSensitiveKey(key) && entry !== undefined && entry !== null
        ? REDACTED
        : sanitizeValue(entry, options, depth + 1, seen)
    ])
  );
}

/**
 * Deep copy without sensitive data: sensitive keys are redacted, free text is scrubbed and
 * errors lose their stack (unless `includeStack`). The input is never mutated.
 */
export function sanitize<T>(value: T, options: SanitizeOptions = {}): T {
  return sanitizeValue(value, options, 0, new WeakSet()) as T;
}

/** j***@g***.com: enough for the owner to recognise it, useless to anybody else */
export function maskEmail(email: string): string {
  const [user = '', domain = ''] = email.split('@');
  const dot = domain.lastIndexOf('.');
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : '';
  return `${user.slice(0, 1)}***@${host.slice(0, 1)}***${tld}`;
}

/** Keeps only the last `visible` characters: ******4567 */
export function maskTail(value: string, visible = 4): string {
  if (value.length <= visible) {
    return '*'.repeat(value.length);
  }
  return '*'.repeat(value.length - visible) + value.slice(-visible);
}
