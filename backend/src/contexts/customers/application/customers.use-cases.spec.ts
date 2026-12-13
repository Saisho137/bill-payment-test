import { describe, expect, it } from '@jest/globals';

import { aCustomer, customerProps } from '../../../../test/builders/checkout.builders';
import { sequentialIds } from '../../../../test/fakes/fixed-clock';
import { InMemoryCustomerRepository } from '../../../../test/fakes/in-memory-customer.repository';
import { UnexpectedError } from '../../../shared/domain/domain-error';
import { CustomerNotFoundError, InvalidCustomerError } from '../domain/customer.errors';

import { GetCustomerUseCase } from './get-customer.use-case';
import { RegisterCustomerUseCase } from './register-customer.use-case';

const { id: _id, ...input } = customerProps();

describe('RegisterCustomerUseCase', () => {
  it('creates a new customer', async () => {
    const repository = new InMemoryCustomerRepository();

    const result = (
      await new RegisterCustomerUseCase(repository, sequentialIds()).execute(input)
    )._unsafeUnwrap();

    expect(result.created).toBe(true);
    expect(repository.customers.size).toBe(1);
  });

  it('returns the existing customer without overwriting their data', async () => {
    const existing = aCustomer();
    const repository = new InMemoryCustomerRepository([existing]);

    const result = (
      await new RegisterCustomerUseCase(repository, sequentialIds()).execute({
        ...input,
        email: 'ANA.PEREZ@example.com',
        fullName: 'Otra Persona'
      })
    )._unsafeUnwrap();

    expect(result).toEqual({ customer: existing, created: false });
  });

  it('reuses the winner when a concurrent request registered the email first', async () => {
    const winner = aCustomer({ id: 'winner' });
    const repository = new InMemoryCustomerRepository();
    repository.raceOnCreate = winner;

    const result = (
      await new RegisterCustomerUseCase(repository, sequentialIds()).execute(input)
    )._unsafeUnwrap();

    expect(result).toEqual({ customer: winner, created: false });
  });

  it('rejects invalid data before touching storage', async () => {
    const repository = new InMemoryCustomerRepository();
    repository.failing = true;

    const error = (
      await new RegisterCustomerUseCase(repository, sequentialIds()).execute({
        ...input,
        phone: '1'
      })
    )._unsafeUnwrapErr();

    expect(error).toBeInstanceOf(InvalidCustomerError);
  });

  it('propagates storage failures', async () => {
    const repository = new InMemoryCustomerRepository();
    repository.failing = true;

    const error = (
      await new RegisterCustomerUseCase(repository, sequentialIds()).execute(input)
    )._unsafeUnwrapErr();

    expect(error).toBeInstanceOf(UnexpectedError);
  });
});

describe('GetCustomerUseCase', () => {
  it('returns the customer or a not found error', async () => {
    const customer = aCustomer();
    const useCase = new GetCustomerUseCase(new InMemoryCustomerRepository([customer]));

    expect((await useCase.execute(customer.id))._unsafeUnwrap()).toBe(customer);
    expect((await useCase.execute('missing'))._unsafeUnwrapErr()).toBeInstanceOf(
      CustomerNotFoundError
    );
  });
});
