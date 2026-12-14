import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse
} from '@nestjs/swagger';

import { RegisterCustomerUseCase } from '../../../contexts/customers/application/register-customer.use-case';
import { ApiProblemResponse } from '../http/api-problem.response';
import { resolveResult } from '../http/resolve-result';

import { RegisterCustomerRequest } from './dto/register-customer.request';
import { RegisteredCustomerResponse } from './dto/registered-customer.response';

@ApiTags('customers')
@Controller({ path: 'customers', version: '1' })
export class CustomersController {
  constructor(private readonly registerCustomer: RegisterCustomerUseCase) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Register the customer of a checkout (find-or-create by email)',
    description:
      'A known email reuses the stored customer without changing it. The answer is the same ' +
      'either way (201 with the id only), so it does not reveal whether an email is registered.'
  })
  @ApiCreatedResponse({ type: RegisteredCustomerResponse })
  @ApiBadRequestResponse({ type: ApiProblemResponse })
  @ApiUnprocessableEntityResponse({ type: ApiProblemResponse })
  async register(@Body() body: RegisterCustomerRequest): Promise<RegisteredCustomerResponse> {
    const { customer } = await resolveResult(this.registerCustomer.execute(body));
    return { id: customer.id };
  }
}
