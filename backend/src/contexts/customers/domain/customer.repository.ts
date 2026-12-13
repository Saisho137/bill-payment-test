import type { UnexpectedError } from '../../../shared/domain/domain-error';
import type { ResultAsync } from '../../../shared/domain/result';

import type { Customer } from './customer.entity';
import type { EmailAlreadyRegisteredError } from './customer.errors';

export interface CustomerRepository {
  findById(id: string): ResultAsync<Customer | null, UnexpectedError>;
  findByEmail(email: string): ResultAsync<Customer | null, UnexpectedError>;
  create(customer: Customer): ResultAsync<Customer, EmailAlreadyRegisteredError | UnexpectedError>;
}

export const CUSTOMER_REPOSITORY = Symbol('CustomerRepository');
