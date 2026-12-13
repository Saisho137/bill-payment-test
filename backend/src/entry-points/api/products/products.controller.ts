import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags
} from '@nestjs/swagger';

import { GetProductUseCase } from '../../../contexts/products/application/get-product.use-case';
import { ListProductsUseCase } from '../../../contexts/products/application/list-products.use-case';
import { ApiProblemResponse } from '../http/api-problem.response';
import { resolveResult } from '../http/resolve-result';

import { ProductStockResponse } from './dto/product-stock.response';
import { ProductResponse } from './dto/product.response';

const uuidPipe = new ParseUUIDPipe();

@ApiTags('products')
@Controller({ path: 'products', version: '1' })
export class ProductsController {
  constructor(
    private readonly listProducts: ListProductsUseCase,
    private readonly getProduct: GetProductUseCase
  ) {}

  @Get()
  @ApiOperation({ summary: 'List the catalog with the units available to buy' })
  @ApiOkResponse({ type: [ProductResponse] })
  async list(): Promise<ProductResponse[]> {
    const products = await resolveResult(this.listProducts.execute());
    return products.map((product) => ProductResponse.from(product));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get one product' })
  @ApiOkResponse({ type: ProductResponse })
  @ApiBadRequestResponse({ type: ApiProblemResponse, description: 'The id is not a UUID' })
  @ApiNotFoundResponse({ type: ApiProblemResponse })
  async findOne(@Param('id', uuidPipe) id: string): Promise<ProductResponse> {
    return ProductResponse.from(await resolveResult(this.getProduct.execute(id)));
  }

  @Get(':id/stock')
  @ApiOperation({ summary: 'Stock breakdown of one product (refreshed after a payment)' })
  @ApiOkResponse({ type: ProductStockResponse })
  @ApiBadRequestResponse({ type: ApiProblemResponse, description: 'The id is not a UUID' })
  @ApiNotFoundResponse({ type: ApiProblemResponse })
  async stock(@Param('id', uuidPipe) id: string): Promise<ProductStockResponse> {
    return ProductStockResponse.from(await resolveResult(this.getProduct.execute(id)));
  }
}
