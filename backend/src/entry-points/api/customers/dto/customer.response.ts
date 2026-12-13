import { ApiProperty } from '@nestjs/swagger';

import type { Customer } from '../../../../contexts/customers/domain/customer.entity';
import { maskEmail, maskTail } from '../../../../shared/security/sensitive-data';

/** Personal data is always masked: the id alone must not expose who the customer is */
export class CustomerResponse {
  @ApiProperty({ format: 'uuid' })
  readonly id!: string;

  @ApiProperty({ example: 'a***@e***.com' })
  readonly email!: string;

  @ApiProperty({ example: '******4567' })
  readonly phone!: string;

  @ApiProperty({ example: 'CC' })
  readonly legalIdType!: string;

  @ApiProperty({ example: '*******050' })
  readonly legalId!: string;

  static from(customer: Customer): CustomerResponse {
    return {
      id: customer.id,
      email: maskEmail(customer.email),
      phone: maskTail(customer.phone),
      legalIdType: customer.legalIdType,
      legalId: maskTail(customer.legalId, 3)
    };
  }
}
