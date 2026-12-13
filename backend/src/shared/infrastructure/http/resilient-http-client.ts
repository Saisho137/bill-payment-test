import { errAsync, okAsync, ResultAsync } from '../../domain/result';

export interface HttpResponse {
  readonly status: number;
  readonly body: unknown;
}

export type HttpFailure =
  | { readonly kind: 'network'; readonly message: string }
  | { readonly kind: 'timeout' }
  | { readonly kind: 'status'; readonly status: number; readonly body: unknown };

export interface SendOptions {
  readonly retry?: boolean;
  readonly timeoutMs?: number;
}

export interface RetryPolicy {
  readonly maxAttempts: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
  /** Per attempt */
  readonly timeoutMs: number;
  /** For the whole call including waits: stays below CloudFront's 30 s origin timeout */
  readonly budgetMs: number;
}

export interface HttpRequest {
  readonly method: 'GET' | 'POST';
  readonly url: string;
  readonly headers?: Record<string, string>;
  readonly body?: unknown;
}

export interface HttpClientDependencies {
  readonly fetch?: typeof fetch;
  readonly random?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  readonly now?: () => number;
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

/** AbortSignal.timeout() rejects with a DOMException named TimeoutError */
const isTimeout = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'name' in error && error.name === 'TimeoutError';

const isRetryable = (failure: HttpFailure): boolean =>
  failure.kind !== 'status' || RETRYABLE_STATUS.has(failure.status);

/**
 * fetch with a timeout per attempt and retries with exponential backoff and **full jitter**
 * (delay = random(0, min(max, base·2^attempt))), so many clients retrying never synchronise.
 * Only transient failures are retried, and only for requests that are safe to repeat.
 */
export class ResilientHttpClient {
  private readonly fetch: typeof fetch;
  private readonly random: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;

  constructor(
    private readonly policy: RetryPolicy,
    dependencies: HttpClientDependencies = {}
  ) {
    this.fetch = dependencies.fetch ?? globalThis.fetch.bind(globalThis);
    this.random = dependencies.random ?? Math.random;
    this.sleep = dependencies.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = dependencies.now ?? Date.now;
  }

  /** Backoff for a given retry number (0-based), exposed for tests and documentation */
  backoffDelay(retry: number): number {
    const ceiling = Math.min(this.policy.maxDelayMs, this.policy.baseDelayMs * 2 ** retry);
    return Math.floor(this.random() * ceiling);
  }

  /**
   * `retry: false` for requests that must reach the server at most once; `timeoutMs` overrides the
   * per-attempt timeout (a single attempt can afford a longer one)
   */
  send(
    request: HttpRequest,
    { retry = true, timeoutMs = this.policy.timeoutMs }: SendOptions = {}
  ): ResultAsync<HttpResponse, HttpFailure> {
    const deadline = this.now() + this.policy.budgetMs;
    const attempt = (number: number): ResultAsync<HttpResponse, HttpFailure> =>
      this.once(request, timeoutMs).orElse((failure) => {
        const delay = this.backoffDelay(number);
        const canRetry =
          retry &&
          isRetryable(failure) &&
          number + 1 < this.policy.maxAttempts &&
          this.now() + delay + timeoutMs <= deadline;
        if (!canRetry) {
          return errAsync(failure);
        }
        return ResultAsync.fromSafePromise(this.sleep(delay)).andThen(() => attempt(number + 1));
      });
    return attempt(0);
  }

  private once(request: HttpRequest, timeoutMs: number): ResultAsync<HttpResponse, HttpFailure> {
    const init: RequestInit = {
      method: request.method,
      headers: { Accept: 'application/json', ...request.headers },
      signal: AbortSignal.timeout(timeoutMs)
    };
    if (request.body !== undefined) {
      init.body = JSON.stringify(request.body);
      init.headers = { ...init.headers, 'Content-Type': 'application/json' };
    }
    return ResultAsync.fromPromise(this.fetch(request.url, init), (error): HttpFailure =>
      isTimeout(error)
        ? { kind: 'timeout' }
        : { kind: 'network', message: error instanceof Error ? error.message : String(error) }
    ).andThen((response) =>
      ResultAsync.fromSafePromise(response.json().catch(() => null)).andThen((body: unknown) =>
        response.ok
          ? okAsync({ status: response.status, body })
          : errAsync<HttpResponse, HttpFailure>({ kind: 'status', status: response.status, body })
      )
    );
  }
}
