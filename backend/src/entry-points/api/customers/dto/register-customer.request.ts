import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsIn, IsString, Length, MaxLength } from 'class-validator';

import {
  LEGAL_ID_TYPES,
  type LegalIdType
} from '../../../../contexts/customers/domain/customer.entity';

/** Shape checks only; the domain validates formats (phone, document per type...) */
export class RegisterCustomerRequest {
  @ApiProperty({ example: 'ana.perez@example.com' })
  @IsEmail()
  @MaxLength(254)
  readonly email!: string;

  @ApiProperty({ example: 'Ana Pérez' })
  @IsString()
  @Length(3, 120)
  readonly fullName!: string;

  @ApiProperty({ example: '3001234567', description: 'Colombian mobile number' })
  @IsString()
  @Length(10, 16)
  readonly phone!: string;

  @ApiProperty({ enum: LEGAL_ID_TYPES, example: 'CC' })
  @IsIn(LEGAL_ID_TYPES)
  readonly legalIdType!: LegalIdType;

  @ApiProperty({ example: '1020304050' })
  @IsString()
  @Length(5, 20)
  readonly legalId!: string;
}
