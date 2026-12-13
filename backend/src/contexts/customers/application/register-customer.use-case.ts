import type { IdGenerator } from '../../../shared/application/id-generator.port';
import type { UseCase } from '../../../shared/application/use-case';
import { UnexpectedError } from '../../../shared/domain/domain-error';
import { errAsync, okAsync, type ResultAsync } from '../../../shared/domain/result';
import { Customer, type LegalIdType } from '../domain/customer.entity';
import { EmailAlreadyRegisteredError, type InvalidCustomerError } from '../domain/customer.errors';
import type { CustomerRepository } from '../domain/customer.repository';

export interface RegisterCustomerInput {
  readonly email: string;
  readonly fullName: string;
  readonly phone: string;
  readonly legalIdType: LegalIdType;
  readonly legalId: string;
}

export interface RegisteredCustomer {
  readonly customer: Customer;
  /** false when the email already belonged to a customer */
  readonly created: boolean;
}

export type RegisterCustomerError = InvalidCustomerError | UnexpectedError;

/**
 * Find-or-create by email. An existing customer is returned as is: an anonymous request must
 * never overwrite someone else's personal data.
 */
export class RegisterCustomerUseCase implements UseCase<
  RegisterCustomerInput,
  RegisteredCustomer,
  RegisterCustomerError
> {
  constructor(
    private readonly customers: CustomerRepository,
    private readonly ids: IdGenerator
  ) {}

  execute(input: RegisterCustomerInput): ResultAsync<RegisteredCustomer, RegisterCustomerError> {
    return Customer.create({ id: this.ids.next(), ...input }).asyncAndThen((candidate) =>
      this.customers.findByEmail(candidate.email).andThen((existing) =>
        existing
          ? okAsync<RegisteredCustomer, RegisterCustomerError>({
              customer: existing,
              created: false
            })
          : this.createOrReuse(candidate)
      )
    );
  }

  /** Two concurrent first checkouts with the same email: the loser reuses the winner's row */
  private createOrReuse(
    candidate: Customer
  ): ResultAsync<RegisteredCustomer, RegisterCustomerError> {
    return this.customers
      .create(candidate)
      .map((customer) => ({ customer, created: true }))
      .orElse((error) =>
        error instanceof EmailAlreadyRegisteredError
          ? this.customers.findByEmail(candidate.email).andThen((existing) =>
              existing
                ? okAsync<RegisteredCustomer, UnexpectedError>({
                    customer: existing,
                    created: false
                  })
                : errAsync(new UnexpectedError('Customer missing after a duplicate email', error))
            )
          : errAsync(error)
      );
  }
}
