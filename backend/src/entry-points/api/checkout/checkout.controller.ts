import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags
} from '@nestjs/swagger';

import { GetAcceptanceTokensUseCase } from '../../../contexts/transactions/application/get-acceptance-tokens.use-case';
import { GetQuoteUseCase } from '../../../contexts/transactions/application/get-quote.use-case';
import { GetTokenizationKeyUseCase } from '../../../contexts/transactions/application/get-tokenization-key.use-case';
import { ApiProblemResponse } from '../http/api-problem.response';
import { resolveResult } from '../http/resolve-result';

import { AcceptanceTokensResponse } from './dto/acceptance-tokens.response';
import { QuoteQuery } from './dto/quote.query';
import { QuoteResponse } from './dto/quote.response';
import { TokenizationKeyResponse } from './dto/tokenization-key.response';

@ApiTags('checkout')
@Controller({ version: '1' })
export class CheckoutController {
  constructor(
    private readonly getQuote: GetQuoteUseCase,
    private readonly getAcceptanceTokens: GetAcceptanceTokensUseCase,
    private readonly getTokenizationKey: GetTokenizationKeyUseCase
  ) {}

  @Get('checkout/quote')
  @ApiOperation({ summary: 'Payment summary: product amount, base fee, delivery fee and total' })
  @ApiOkResponse({ type: QuoteResponse })
  @ApiBadRequestResponse({ type: ApiProblemResponse })
  @ApiNotFoundResponse({ type: ApiProblemResponse })
  @ApiConflictResponse({ type: ApiProblemResponse, description: 'Not enough units available' })
  async quote(@Query() query: QuoteQuery): Promise<QuoteResponse> {
    return QuoteResponse.from(await resolveResult(this.getQuote.execute(query)));
  }

  @Get('payment-gateway/acceptance-tokens')
  @ApiOperation({ summary: 'Consent documents the customer must accept before paying' })
  @ApiOkResponse({ type: AcceptanceTokensResponse })
  @ApiServiceUnavailableResponse({ type: ApiProblemResponse })
  async acceptanceTokens(): Promise<AcceptanceTokensResponse> {
    return AcceptanceTokensResponse.from(await resolveResult(this.getAcceptanceTokens.execute()));
  }

  @Get('payment-gateway/tokenization-key')
  @ApiOperation({
    summary: 'Public RSA key to encrypt card data in the browser (JWE) before tokenizing it',
    description: 'Relayed from the gateway, which does not allow browsers to read it directly.'
  })
  @ApiOkResponse({ type: TokenizationKeyResponse })
  @ApiServiceUnavailableResponse({ type: ApiProblemResponse })
  async tokenizationKey(): Promise<TokenizationKeyResponse> {
    return { publicKey: await resolveResult(this.getTokenizationKey.execute()) };
  }
}
