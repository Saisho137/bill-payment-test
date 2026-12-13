import { isValidCvc, isValidExpiry } from '../card/card-expiry';
import { isValidCardNumber } from '../card/card-number';

import { type LegalIdType, REGIONS } from './colombia';

export interface CustomerDetails {
  readonly email: string;
  readonly fullName: string;
  readonly phone: string;
  readonly legalIdType: LegalIdType;
  readonly legalId: string;
}

export interface DeliveryDetails {
  readonly addressLine: string;
  readonly city: string;
  readonly region: string;
  readonly postalCode: string;
}

export interface CardDetails {
  readonly number: string;
  readonly holder: string;
  readonly expiry: string;
  readonly cvc: string;
  readonly installments: number;
}

export interface CheckoutDetailsForm {
  readonly customer: CustomerDetails;
  readonly delivery: DeliveryDetails;
  readonly card: CardDetails;
}

export type FieldErrors = Partial<Record<string, string>>;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FULL_NAME = /^[\p{L}][\p{L}'.-]*(\s+[\p{L}][\p{L}'.-]*)+$/u;
const MOBILE = /^3\d{9}$/;
const LEGAL_ID: Record<LegalIdType, RegExp> = {
  CC: /^\d{6,10}$/,
  CE: /^[A-Z0-9]{6,12}$/,
  NIT: /^\d{9,10}$/,
  PP: /^[A-Z0-9]{6,12}$/,
  TI: /^\d{10,11}$/
};

export const normalizePhone = (phone: string): string =>
  phone.replace(/[\s()-]/g, '').replace(/^\+?57/, '');

export const normalizeLegalId = (legalId: string): string =>
  legalId.replace(/[\s.-]/g, '').toUpperCase();

/**
 * Same rules as the API, so the user fixes mistakes before anything is sent. Messages are
 * written for the customer (Spanish, actionable).
 */
export function validateCheckoutDetails(form: CheckoutDetailsForm, today: Date): FieldErrors {
  const { customer, delivery, card } = form;
  const errors: FieldErrors = {};
  const check = (field: string, valid: boolean, message: string) => {
    if (!valid) {
      errors[field] = message;
    }
  };
  check(
    'email',
    EMAIL.test(customer.email.trim()),
    'Escribe un correo válido, por ejemplo ana@correo.com'
  );
  check('fullName', FULL_NAME.test(customer.fullName.trim()), 'Escribe tu nombre y apellido');
  check(
    'phone',
    MOBILE.test(normalizePhone(customer.phone)),
    'Escribe un celular colombiano de 10 dígitos'
  );
  check(
    'legalId',
    LEGAL_ID[customer.legalIdType].test(normalizeLegalId(customer.legalId)),
    'El número no coincide con el tipo de documento'
  );
  check('addressLine', delivery.addressLine.trim().length >= 5, 'Escribe la dirección completa');
  check('city', delivery.city.trim().length >= 2, 'Escribe la ciudad');
  check(
    'region',
    (REGIONS as readonly string[]).includes(delivery.region),
    'Elige el departamento'
  );
  check(
    'postalCode',
    delivery.postalCode.trim() === '' || /^\d{6}$/.test(delivery.postalCode.trim()),
    'El código postal tiene 6 dígitos'
  );
  check(
    'cardNumber',
    isValidCardNumber(card.number),
    'Revisa el número: solo aceptamos Visa y Mastercard'
  );
  check(
    'cardHolder',
    card.holder.trim().length >= 3,
    'Escribe el nombre como aparece en la tarjeta'
  );
  check('cardExpiry', isValidExpiry(card.expiry, today), 'Revisa la fecha de vencimiento (MM/AA)');
  check('cardCvc', isValidCvc(card.cvc), 'El código de seguridad tiene 3 dígitos');
  return errors;
}
