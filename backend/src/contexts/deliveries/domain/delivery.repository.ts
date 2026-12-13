import type { UnexpectedError } from '../../../shared/domain/domain-error';
import type { ResultAsync } from '../../../shared/domain/result';

import type { Delivery } from './delivery';

export interface DeliveryRepository {
  findById(id: string): ResultAsync<Delivery | null, UnexpectedError>;
}

export const DELIVERY_REPOSITORY = Symbol('DeliveryRepository');
