import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested
} from 'class-validator';

import { COLOMBIAN_REGIONS } from '../../../../contexts/deliveries/domain/colombian-regions';
import { CARD_BRANDS } from '../../../../contexts/transactions/domain/payment-details';

export class DeliveryRequest {
  @ApiProperty({ example: 'Ana Pérez' })
  @IsString()
  @Length(3, 120)
  readonly recipientName!: string;

  @ApiProperty({ example: '3001234567' })
  @IsString()
  @Length(10, 16)
  readonly phone!: string;

  @ApiProperty({ example: 'Calle 10 # 43-12, apto 501' })
  @IsString()
  @Length(5, 200)
  readonly addressLine!: string;

  @ApiProperty({ example: 'Medellín' })
  @IsString()
  @Length(2, 80)
  readonly city!: string;

  @ApiProperty({ enum: COLOMBIAN_REGIONS, example: 'Antioquia' })
  @IsIn(COLOMBIAN_REGIONS)
  readonly region!: string;

  @ApiPropertyOptional({ example: '050021' })
  @IsOptional()
  @Matches(/^\d{6}$/)
  readonly postalCode?: string;
}

/** The card itself is tokenized in the browser: only the token and display data travel here */
export class PaymentRequest {
  @ApiProperty({ example: 'tok_test_12345_abcdef', description: 'Gateway card token' })
  @IsString()
  @Length(8, 200)
  readonly cardToken!: string;

  @ApiProperty({ enum: CARD_BRANDS })
  @IsIn(CARD_BRANDS)
  readonly brand!: string;

  @ApiProperty({ example: '4242' })
  @Matches(/^\d{4}$/)
  readonly lastFour!: string;

  @ApiProperty({ minimum: 1, maximum: 36, example: 1 })
  @IsInt()
  @Min(1)
  @Max(36)
  readonly installments!: number;
}

export class CreateTransactionRequest {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  readonly productId!: string;

  @ApiProperty({ minimum: 1, maximum: 5, example: 1 })
  @IsInt()
  @Min(1)
  @Max(5)
  readonly quantity!: number;

  @ApiProperty({ format: 'uuid', description: 'From POST /customers' })
  @IsUUID()
  readonly customerId!: string;

  @ApiProperty({ type: DeliveryRequest })
  @ValidateNested()
  @Type(() => DeliveryRequest)
  readonly delivery!: DeliveryRequest;

  @ApiProperty({ type: PaymentRequest })
  @ValidateNested()
  @Type(() => PaymentRequest)
  readonly payment!: PaymentRequest;

  @ApiProperty({ description: 'From GET /payment-gateway/acceptance-tokens, once accepted' })
  @IsString()
  @Length(10, 2000)
  readonly acceptanceToken!: string;

  @ApiProperty({ description: 'From GET /payment-gateway/acceptance-tokens, once accepted' })
  @IsString()
  @Length(10, 2000)
  readonly personalAuthToken!: string;

  @ApiProperty({
    example: 25_230_000,
    description: 'Total shown in the summary (GET /checkout/quote)'
  })
  @IsInt()
  @Min(1)
  readonly expectedTotalInCents!: number;
}
