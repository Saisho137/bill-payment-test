import type { UseCase } from '../../../shared/application/use-case';
import type { UnexpectedError } from '../../../shared/domain/domain-error';
import { err, ok, type ResultAsync } from '../../../shared/domain/result';
import type { Customer } from '../domain/customer.entity';
import { CustomerNotFoundError } from '../domain/customer.errors';
import type { CustomerRepository } from '../domain/customer.repository';

export type GetCustomerError = CustomerNotFoundError | UnexpectedError;

export class GetCustomerUseCase implements UseCase<string, Customer, GetCustomerError> {
  constructor(private readonly customers: CustomerRepository) {}

  execute(customerId: string): ResultAsync<Customer, GetCustomerError> {
    return this.customers
      .findById(customerId)
      .andThen((customer) =>
        customer ? ok(customer) : err(new CustomerNotFoundError(customerId))
      );
  }
}
