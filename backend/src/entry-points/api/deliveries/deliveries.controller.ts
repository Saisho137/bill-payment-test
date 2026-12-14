import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags
} from '@nestjs/swagger';

import { GetDeliveryUseCase } from '../../../contexts/deliveries/application/get-delivery.use-case';
import { ApiProblemResponse } from '../http/api-problem.response';
import { resolveResult } from '../http/resolve-result';

import { DeliveryResponse } from './dto/delivery.response';

@ApiTags('deliveries')
@Controller({ path: 'deliveries', version: '1' })
export class DeliveriesController {
  constructor(private readonly getDelivery: GetDeliveryUseCase) {}

  @Get(':id')
  @ApiOperation({ summary: 'Delivery status: PENDING, ASSIGNED (paid) or CANCELLED' })
  @ApiOkResponse({ type: DeliveryResponse })
  @ApiBadRequestResponse({ type: ApiProblemResponse, description: 'The id is not a UUID' })
  @ApiNotFoundResponse({ type: ApiProblemResponse })
  async findOne(@Param('id', new ParseUUIDPipe()) id: string): Promise<DeliveryResponse> {
    return DeliveryResponse.from(await resolveResult(this.getDelivery.execute(id)));
  }
}
