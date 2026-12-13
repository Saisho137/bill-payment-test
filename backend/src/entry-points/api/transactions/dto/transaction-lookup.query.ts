import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class TransactionLookupQuery {
  @ApiProperty({ format: 'uuid', description: 'The Idempotency-Key sent when paying' })
  @IsUUID()
  readonly idempotencyKey!: string;
}
