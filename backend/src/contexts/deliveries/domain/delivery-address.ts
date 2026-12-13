import { err, ok, type Result } from '../../../shared/domain/result';

import { COLOMBIAN_REGIONS, type ColombianRegion } from './colombian-regions';
import { InvalidDeliveryAddressError } from './delivery.errors';

export interface DeliveryAddress {
  readonly recipientName: string;
  readonly phone: string;
  readonly addressLine: string;
  readonly city: string;
  readonly region: ColombianRegion;
  readonly postalCode: string | null;
}

export interface DeliveryAddressInput {
  readonly recipientName: string;
  readonly phone: string;
  readonly addressLine: string;
  readonly city: string;
  readonly region: string;
  readonly postalCode?: string | null;
}

const MOBILE = /^3\d{9}$/;
const POSTAL_CODE = /^\d{6}$/;
const clean = (value: string): string => value.trim().replace(/\s+/g, ' ');

const isRegion = (value: string): value is ColombianRegion =>
  (COLOMBIAN_REGIONS as readonly string[]).includes(value);

/** Normalized, validated shipping address inside Colombia */
export function createDeliveryAddress(
  input: DeliveryAddressInput
): Result<DeliveryAddress, InvalidDeliveryAddressError> {
  const address = {
    recipientName: clean(input.recipientName),
    phone: input.phone.replace(/[\s()-]/g, '').replace(/^\+?57/, ''),
    addressLine: clean(input.addressLine),
    city: clean(input.city),
    region: clean(input.region),
    postalCode: input.postalCode ? input.postalCode.trim() : null
  };
  if (address.recipientName.length < 3 || address.recipientName.length > 120) {
    return err(new InvalidDeliveryAddressError('recipientName', 'must have 3 to 120 characters'));
  }
  if (!MOBILE.test(address.phone)) {
    return err(new InvalidDeliveryAddressError('phone', 'must be a Colombian mobile number'));
  }
  if (address.addressLine.length < 5 || address.addressLine.length > 200) {
    return err(new InvalidDeliveryAddressError('addressLine', 'must have 5 to 200 characters'));
  }
  if (address.city.length < 2 || address.city.length > 80) {
    return err(new InvalidDeliveryAddressError('city', 'must have 2 to 80 characters'));
  }
  if (!isRegion(address.region)) {
    return err(new InvalidDeliveryAddressError('region', 'must be a department of Colombia'));
  }
  if (address.postalCode !== null && !POSTAL_CODE.test(address.postalCode)) {
    return err(new InvalidDeliveryAddressError('postalCode', 'must have 6 digits'));
  }
  return ok({ ...address, region: address.region });
}
