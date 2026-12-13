import type { CustomerDetails } from '@/domain/checkout/checkout-details';
import type { AcceptanceTokens, Quote, Transaction } from '@/domain/checkout/transaction';

import { baseApi } from './base-api';

export interface RegisteredCustomer {
  readonly id: string;
}

export interface CreateTransactionBody {
  readonly productId: string;
  readonly quantity: number;
  readonly customerId: string;
  readonly delivery: {
    readonly recipientName: string;
    readonly phone: string;
    readonly addressLine: string;
    readonly city: string;
    readonly region: string;
    readonly postalCode?: string;
  };
  readonly payment: {
    readonly cardToken: string;
    readonly brand: string;
    readonly lastFour: string;
    readonly installments: number;
  };
  readonly acceptanceToken: string;
  readonly personalAuthToken: string;
  readonly expectedTotalInCents: number;
}

export const checkoutApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getQuote: build.query<Quote, { productId: string; quantity: number }>({
      query: ({ productId, quantity }) => ({
        url: '/checkout/quote',
        params: { productId, quantity }
      })
    }),
    // Single-use tokens: never reuse a cached pair across checkouts
    getAcceptanceTokens: build.query<AcceptanceTokens, void>({
      query: () => '/payment-gateway/acceptance-tokens',
      keepUnusedDataFor: 0
    }),
    registerCustomer: build.mutation<RegisteredCustomer, CustomerDetails>({
      query: (customer) => ({ url: '/customers', method: 'POST', body: customer })
    }),
    createTransaction: build.mutation<
      Transaction,
      { idempotencyKey: string; body: CreateTransactionBody }
    >({
      query: ({ idempotencyKey, body }) => ({
        url: '/transactions',
        method: 'POST',
        headers: { 'Idempotency-Key': idempotencyKey },
        body
      })
    }),
    getTransaction: build.query<Transaction, string>({
      query: (id) => `/transactions/${id}`
    }),
    findTransactionByKey: build.query<Transaction, string>({
      // Header, not query string: the key would otherwise land in access logs
      query: (idempotencyKey) => ({
        url: '/transactions',
        headers: { 'Idempotency-Key': idempotencyKey }
      })
    })
  })
});

export const { useGetQuoteQuery, useGetAcceptanceTokensQuery, useGetTransactionQuery } =
  checkoutApi;
