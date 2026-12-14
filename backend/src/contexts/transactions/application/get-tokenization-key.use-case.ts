import type { Cache } from '../../../shared/application/cache.port';
import type { UseCase } from '../../../shared/application/use-case';
import { okAsync, type ResultAsync } from '../../../shared/domain/result';
import type { PaymentGateway } from '../domain/payment-gateway.port';
import type { PaymentGatewayUnavailableError } from '../domain/transaction.errors';

const CACHE_KEY = 'payment-gateway:tokenization-key';
const TTL_MS = 60 * 60_000;

/**
 * Public RSA key for encrypting card data in the browser. The gateway does not allow browsers to
 * fetch it (no CORS), so the API relays it. It is public and stable: cached for an hour.
 */
export class GetTokenizationKeyUseCase implements UseCase<
  void,
  string,
  PaymentGatewayUnavailableError
> {
  constructor(
    private readonly gateway: PaymentGateway,
    private readonly cache: Cache
  ) {}

  execute(): ResultAsync<string, PaymentGatewayUnavailableError> {
    const cached = this.cache.get<string>(CACHE_KEY);
    if (cached) {
      return okAsync(cached);
    }
    return this.gateway.getTokenizationKey().map((key) => {
      this.cache.set(CACHE_KEY, key, TTL_MS);
      return key;
    });
  }
}
