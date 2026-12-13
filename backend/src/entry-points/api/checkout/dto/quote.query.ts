import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsUUID, Max, Min } from 'class-validator';

export class QuoteQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  readonly productId!: string;

  @ApiProperty({ minimum: 1, maximum: 5, example: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  readonly quantity!: number;
}
