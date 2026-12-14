import type { UseCase } from '../../../shared/application/use-case';
import type { ResultAsync } from '../../../shared/domain/result';
import type { AcceptanceTokens, PaymentGateway } from '../domain/payment-gateway.port';
import type { PaymentGatewayUnavailableError } from '../domain/transaction.errors';

/**
 * The gateway's consent tokens (terms + personal data). They are single-use and expire within
 * an hour, so every checkout gets fresh ones: caching them would make the second payment fail.
 */
export class GetAcceptanceTokensUseCase implements UseCase<
  void,
  AcceptanceTokens,
  PaymentGatewayUnavailableError
> {
  constructor(private readonly gateway: PaymentGateway) {}

  execute(): ResultAsync<AcceptanceTokens, PaymentGatewayUnavailableError> {
    return this.gateway.getAcceptanceTokens();
  }
}
