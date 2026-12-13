import { ApiProperty } from '@nestjs/swagger';

import type { AcceptanceTokens } from '../../../../contexts/transactions/domain/payment-gateway.port';

export class AcceptanceTokensResponse {
  @ApiProperty({ description: 'Token proving the terms and conditions were shown' })
  readonly acceptanceToken!: string;

  @ApiProperty({ description: 'Terms and conditions document' })
  readonly acceptancePermalink!: string;

  @ApiProperty({ description: 'Token proving the personal data authorization was shown' })
  readonly personalAuthToken!: string;

  @ApiProperty({ description: 'Personal data authorization document' })
  readonly personalAuthPermalink!: string;

  static from(tokens: AcceptanceTokens): AcceptanceTokensResponse {
    return { ...tokens };
  }
}
