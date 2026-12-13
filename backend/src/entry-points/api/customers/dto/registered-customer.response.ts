import { ApiProperty } from '@nestjs/swagger';

/**
 * Only the id: echoing stored data (even masked) or answering differently for a known email
 * would let anyone check whether an email belongs to a customer.
 */
export class RegisteredCustomerResponse {
  @ApiProperty({ format: 'uuid' })
  readonly id!: string;
}
