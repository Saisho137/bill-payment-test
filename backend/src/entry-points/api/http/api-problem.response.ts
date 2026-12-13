import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

/** Swagger model of the RFC 9457 body returned by ProblemDetailsFilter */
export class ApiProblemResponse {
  @ApiProperty({ example: 'about:blank' })
  readonly type!: string;

  @ApiProperty({ example: 'Not Found' })
  readonly title!: string;

  @ApiProperty({ example: 404 })
  readonly status!: number;

  @ApiProperty({ example: 'Product 0193... was not found' })
  readonly detail!: string;

  @ApiProperty({ example: 'PRODUCT_NOT_FOUND' })
  readonly code!: string;

  @ApiProperty({ example: '/api/v1/products/0193...' })
  readonly instance!: string;

  @ApiProperty({ description: 'Correlates with the X-Request-Id header and the logs' })
  readonly traceId!: string;

  @ApiPropertyOptional({
    description: 'Seconds to wait before retrying (429 answers)',
    example: 600
  })
  readonly retryAfterSeconds?: number;

  @ApiPropertyOptional({ type: [String], description: 'Field-level validation messages' })
  readonly errors?: string[];
}
