import { ApiProperty } from '@nestjs/swagger';

export class TokenizationKeyResponse {
  @ApiProperty({ description: 'RSA public key in PEM format' })
  readonly publicKey!: string;
}
