import type { Product } from '@/domain/catalog/product';

import { baseApi } from './base-api';

export const catalogApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getProducts: build.query<Product[], void>({
      query: () => '/products',
      providesTags: (products = []) => [
        { type: 'Product', id: 'LIST' },
        ...products.map(({ id }) => ({ type: 'Product' as const, id }))
      ]
    })
  })
});

export const { useGetProductsQuery } = catalogApi;
