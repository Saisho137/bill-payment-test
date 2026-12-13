import { describe, expect, it } from '@jest/globals';

import { aDelivery } from '../../../../test/builders/checkout.builders';
import { okAsync } from '../../../shared/domain/result';
import { DeliveryNotFoundError } from '../domain/delivery.errors';

import { GetDeliveryUseCase } from './get-delivery.use-case';

describe('GetDeliveryUseCase', () => {
  it('returns the delivery or a not found error', async () => {
    const delivery = aDelivery();
    const useCase = new GetDeliveryUseCase({
      findById: (id) => okAsync(id === delivery.id ? delivery : null)
    });

    expect((await useCase.execute(delivery.id))._unsafeUnwrap()).toBe(delivery);
    expect((await useCase.execute('missing'))._unsafeUnwrapErr()).toBeInstanceOf(
      DeliveryNotFoundError
    );
  });
});
