import type { Customer } from '../../src/contexts/customers/domain/customer.entity';
import { EmailAlreadyRegisteredError } from '../../src/contexts/customers/domain/customer.errors';
import type { CustomerRepository } from '../../src/contexts/customers/domain/customer.repository';
import { UnexpectedError } from '../../src/shared/domain/domain-error';
import { errAsync, okAsync, type ResultAsync } from '../../src/shared/domain/result';

export class InMemoryCustomerRepository implements CustomerRepository {
  readonly customers = new Map<string, Customer>();
  failing = false;
  /** Simulates another request registering the same email between our read and our write */
  raceOnCreate: Customer | null = null;

  constructor(customers: Customer[] = []) {
    customers.forEach((customer) => this.customers.set(customer.id, customer));
  }

  findById(id: string): ResultAsync<Customer | null, UnexpectedError> {
    return this.failing
      ? errAsync(new UnexpectedError('db down'))
      : okAsync(this.customers.get(id) ?? null);
  }

  findByEmail(email: string): ResultAsync<Customer | null, UnexpectedError> {
    if (this.failing) {
      return errAsync(new UnexpectedError('db down'));
    }
    return okAsync(
      [...this.customers.values()].find((customer) => customer.email === email) ?? null
    );
  }

  create(customer: Customer): ResultAsync<Customer, EmailAlreadyRegisteredError | UnexpectedError> {
    if (this.raceOnCreate) {
      this.customers.set(this.raceOnCreate.id, this.raceOnCreate);
      this.raceOnCreate = null;
      return errAsync(new EmailAlreadyRegisteredError());
    }
    this.customers.set(customer.id, customer);
    return okAsync(customer);
  }
}
