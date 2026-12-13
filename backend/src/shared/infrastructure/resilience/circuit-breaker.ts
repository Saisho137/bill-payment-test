import { errAsync, type ResultAsync } from '../../domain/result';

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerOptions {
  /** Consecutive failures that open the circuit */
  readonly failureThreshold: number;
  /** How long it stays open before letting a single trial call through */
  readonly openMs: number;
}

/**
 * Stops hammering a dependency that is down: after N consecutive failures, calls fail fast for
 * `openMs`; then one trial call decides whether the circuit closes again or re-opens.
 */
export class CircuitBreaker {
  private failures = 0;
  private openedAt: number | null = null;
  private trialInFlight = false;

  constructor(
    private readonly options: CircuitBreakerOptions,
    private readonly now: () => number = Date.now
  ) {}

  get state(): CircuitState {
    if (this.openedAt === null) {
      return 'CLOSED';
    }
    return this.now() - this.openedAt >= this.options.openMs ? 'HALF_OPEN' : 'OPEN';
  }

  execute<T, E>(
    operation: () => ResultAsync<T, E>,
    isFailure: (error: E) => boolean,
    rejected: () => E
  ): ResultAsync<T, E> {
    const state = this.state;
    if (state === 'OPEN' || (state === 'HALF_OPEN' && this.trialInFlight)) {
      return errAsync(rejected());
    }
    const isTrial = state === 'HALF_OPEN';
    this.trialInFlight = isTrial;
    return operation()
      .map((value) => {
        this.close();
        return value;
      })
      .mapErr((error) => {
        if (isFailure(error)) {
          this.recordFailure(isTrial);
        } else {
          // A business rejection proves the dependency is up
          this.close();
        }
        return error;
      });
  }

  private close(): void {
    this.failures = 0;
    this.openedAt = null;
    this.trialInFlight = false;
  }

  private recordFailure(wasTrial: boolean): void {
    this.trialInFlight = false;
    this.failures += 1;
    if (wasTrial || this.failures >= this.options.failureThreshold) {
      this.openedAt = this.now();
    }
  }
}
