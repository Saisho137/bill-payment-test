import { ApiProperty } from '@nestjs/swagger';

export class SessionResponse {
  @ApiProperty({ format: 'date-time', description: 'When the anonymous session expires' })
  readonly expiresAt!: string;
}
