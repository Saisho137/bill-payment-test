import type { UseCase } from '../../../shared/application/use-case';
import type { UnexpectedError } from '../../../shared/domain/domain-error';
import { err, ok, type ResultAsync } from '../../../shared/domain/result';
import type { Delivery } from '../domain/delivery';
import { DeliveryNotFoundError } from '../domain/delivery.errors';
import type { DeliveryRepository } from '../domain/delivery.repository';

export type GetDeliveryError = DeliveryNotFoundError | UnexpectedError;

export class GetDeliveryUseCase implements UseCase<string, Delivery, GetDeliveryError> {
  constructor(private readonly deliveries: DeliveryRepository) {}

  execute(deliveryId: string): ResultAsync<Delivery, GetDeliveryError> {
    return this.deliveries
      .findById(deliveryId)
      .andThen((delivery) =>
        delivery ? ok(delivery) : err(new DeliveryNotFoundError(deliveryId))
      );
  }
}
