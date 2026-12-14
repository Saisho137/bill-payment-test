import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse
} from '@nestjs/swagger';
import type { Response } from 'express';

import { CreateTransactionUseCase } from '../../../contexts/transactions/application/create-transaction.use-case';
import { GetTransactionUseCase } from '../../../contexts/transactions/application/get-transaction.use-case';
import { ApiProblemResponse } from '../http/api-problem.response';
import { IdempotencyKey } from '../http/idempotency-key.decorator';
import { PaymentAttempt } from '../http/rate-limit';
import { resolveResult } from '../http/resolve-result';

import { CreateTransactionRequest } from './dto/create-transaction.request';
import { TransactionResponse } from './dto/transaction.response';

@ApiTags('transactions')
@Controller({ path: 'transactions', version: '1' })
export class TransactionsController {
  constructor(
    private readonly createTransaction: CreateTransactionUseCase,
    private readonly getTransaction: GetTransactionUseCase
  ) {}

  @Post()
  @PaymentAttempt()
  @ApiOperation({
    summary: 'Pay: creates the transaction (PENDING) and charges the card token',
    description:
      'Idempotent: repeating the request with the same Idempotency-Key returns the same ' +
      'transaction without charging again (header Idempotent-Replayed: true). The final status ' +
      'arrives asynchronously: poll GET /transactions/{id}.\n\n' +
      'Rate limits (in memory, configurable through environment variables): payment attempts per ' +
      'browser session (default 5 every 10 minutes) and per customer email (default 5 every 15 ' +
      'minutes). A 429 answer carries Retry-After and retryAfterSeconds.'
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'UUID v4 per checkout attempt'
  })
  @ApiCreatedResponse({ type: TransactionResponse })
  @ApiBadRequestResponse({
    type: ApiProblemResponse,
    description: 'Invalid body or missing/invalid Idempotency-Key header'
  })
  @ApiNotFoundResponse({ type: ApiProblemResponse, description: 'Product or customer not found' })
  @ApiConflictResponse({
    type: ApiProblemResponse,
    description: 'Out of stock, total changed or request in progress'
  })
  @ApiUnprocessableEntityResponse({ type: ApiProblemResponse })
  @ApiTooManyRequestsResponse({
    type: ApiProblemResponse,
    description: 'Too many payment attempts'
  })
  async create(
    @IdempotencyKey() idempotencyKey: string,
    @Body() body: CreateTransactionRequest,
    @Res({ passthrough: true }) response: Response
  ): Promise<TransactionResponse> {
    const { transaction, replayed } = await resolveResult(
      this.createTransaction.execute({ idempotencyKey, ...body })
    );
    if (replayed) {
      response.setHeader('Idempotent-Replayed', 'true');
    }
    return TransactionResponse.from(transaction);
  }

  @Get()
  @ApiOperation({
    summary: 'Find the transaction created with an Idempotency-Key',
    description:
      'Lets the client recover after a refresh in the middle of the payment. The key travels ' +
      'in the header, never in the URL, so it does not end up in access logs.'
  })
  @ApiHeader({ name: 'Idempotency-Key', required: true, description: 'UUID v4 sent when paying' })
  @ApiOkResponse({ type: TransactionResponse })
  @ApiBadRequestResponse({
    type: ApiProblemResponse,
    description: 'Missing or invalid Idempotency-Key header'
  })
  @ApiNotFoundResponse({
    type: ApiProblemResponse,
    description: 'The payment never reached the API'
  })
  async findByIdempotencyKey(
    @IdempotencyKey() idempotencyKey: string
  ): Promise<TransactionResponse> {
    return TransactionResponse.from(
      await resolveResult(this.getTransaction.execute({ idempotencyKey }))
    );
  }

  @Get(':id')
  @ApiOperation({ summary: 'Transaction status (refreshed from the gateway while PENDING)' })
  @ApiOkResponse({ type: TransactionResponse })
  @ApiBadRequestResponse({ type: ApiProblemResponse, description: 'The id is not a UUID' })
  @ApiNotFoundResponse({ type: ApiProblemResponse })
  async findOne(@Param('id', new ParseUUIDPipe()) id: string): Promise<TransactionResponse> {
    return TransactionResponse.from(await resolveResult(this.getTransaction.execute({ id })));
  }
}
