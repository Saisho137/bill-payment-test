import { err, ok, type Result } from '../../../shared/domain/result';

import { InvalidCustomerError } from './customer.errors';

export const LEGAL_ID_TYPES = ['CC', 'CE', 'NIT', 'PP', 'TI'] as const;
export type LegalIdType = (typeof LEGAL_ID_TYPES)[number];

export interface CustomerProps {
  readonly id: string;
  readonly email: string;
  readonly fullName: string;
  readonly phone: string;
  readonly legalIdType: LegalIdType;
  readonly legalId: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
/** Letters (with accents), spaces, apostrophes, dots and hyphens; at least two words */
const FULL_NAME = /^[\p{L}][\p{L}'.-]*(\s+[\p{L}][\p{L}'.-]*)+$/u;
/** Colombian mobile numbers: 10 digits starting with 3 */
const MOBILE = /^3\d{9}$/;

/** Formats accepted per Colombian document type */
const LEGAL_ID: Record<LegalIdType, RegExp> = {
  CC: /^\d{6,10}$/,
  CE: /^[A-Z0-9]{6,12}$/,
  NIT: /^\d{9,10}$/,
  PP: /^[A-Z0-9]{6,12}$/,
  TI: /^\d{10,11}$/
};

const normalizePhone = (phone: string): string =>
  phone.replace(/[\s()-]/g, '').replace(/^\+?57/, '');

export class Customer {
  private constructor(private readonly props: CustomerProps) {}

  /** Normalizes the input (case, spaces, country prefix) and validates every field */
  static create(input: CustomerProps): Result<Customer, InvalidCustomerError> {
    const props: CustomerProps = {
      id: input.id,
      email: input.email.trim().toLowerCase(),
      fullName: input.fullName.trim().replace(/\s+/g, ' '),
      phone: normalizePhone(input.phone),
      legalIdType: input.legalIdType,
      legalId: input.legalId.replace(/[\s.-]/g, '').toUpperCase()
    };
    if (!EMAIL.test(props.email) || props.email.length > 254) {
      return err(new InvalidCustomerError('email', 'must be a valid email address'));
    }
    if (!FULL_NAME.test(props.fullName) || props.fullName.length > 120) {
      return err(new InvalidCustomerError('fullName', 'must contain a first and a last name'));
    }
    if (!MOBILE.test(props.phone)) {
      return err(new InvalidCustomerError('phone', 'must be a Colombian mobile number'));
    }
    if (!LEGAL_ID_TYPES.includes(props.legalIdType)) {
      return err(new InvalidCustomerError('legalIdType', 'is not supported'));
    }
    if (!LEGAL_ID[props.legalIdType].test(props.legalId)) {
      return err(
        new InvalidCustomerError('legalId', `does not match the ${props.legalIdType} format`)
      );
    }
    return ok(new Customer(props));
  }

  get id(): string {
    return this.props.id;
  }

  get email(): string {
    return this.props.email;
  }

  get fullName(): string {
    return this.props.fullName;
  }

  get phone(): string {
    return this.props.phone;
  }

  get legalIdType(): LegalIdType {
    return this.props.legalIdType;
  }

  get legalId(): string {
    return this.props.legalId;
  }
}
