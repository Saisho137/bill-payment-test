import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse
} from '@nestjs/swagger';
import type { Response } from 'express';

import { GetCustomerUseCase } from '../../../contexts/customers/application/get-customer.use-case';
import { RegisterCustomerUseCase } from '../../../contexts/customers/application/register-customer.use-case';
import { ApiProblemResponse } from '../http/api-problem.response';
import { resolveResult } from '../http/resolve-result';

import { CustomerResponse } from './dto/customer.response';
import { RegisterCustomerRequest } from './dto/register-customer.request';

@ApiTags('customers')
@Controller({ path: 'customers', version: '1' })
export class CustomersController {
  constructor(
    private readonly registerCustomer: RegisterCustomerUseCase,
    private readonly getCustomer: GetCustomerUseCase
  ) {}

  @Post()
  @ApiOperation({
    summary: 'Register the customer of a checkout (find-or-create by email)',
    description: 'An existing email returns the stored customer unchanged (200).'
  })
  @ApiCreatedResponse({ type: CustomerResponse, description: 'New customer' })
  @ApiOkResponse({ type: CustomerResponse, description: 'The email was already registered' })
  @ApiUnprocessableEntityResponse({ type: ApiProblemResponse })
  async register(
    @Body() body: RegisterCustomerRequest,
    @Res({ passthrough: true }) response: Response
  ): Promise<CustomerResponse> {
    const { customer, created } = await resolveResult(this.registerCustomer.execute(body));
    response.status(created ? 201 : 200);
    return CustomerResponse.from(customer);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a customer (personal data masked)' })
  @ApiOkResponse({ type: CustomerResponse })
  @ApiNotFoundResponse({ type: ApiProblemResponse })
  async findOne(@Param('id', new ParseUUIDPipe()) id: string): Promise<CustomerResponse> {
    return CustomerResponse.from(await resolveResult(this.getCustomer.execute(id)));
  }
}
