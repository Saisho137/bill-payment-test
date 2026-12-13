import { configureStore } from '@reduxjs/toolkit';
import { setupListeners } from '@reduxjs/toolkit/query';

import { checkoutPersistence } from '@/application/checkout/checkout.listener';
import { loadCheckout } from '@/application/checkout/checkout.persistence';
import type { ThunkExtra } from '@/application/checkout/checkout.thunks';
import { rootReducer, type RootState } from '@/application/root-reducer';
import { baseApi } from '@/infrastructure/api/base-api';
import { env } from '@/infrastructure/config/env';
import { GatewayCardTokenizer } from '@/infrastructure/gateway/card-tokenizer';

export interface StoreOptions {
  readonly preloadedState?: Partial<RootState>;
  /** Adapters injected into thunks (tests replace the card tokenizer) */
  readonly extra?: Partial<ThunkExtra>;
}

const defaultExtra = (): ThunkExtra => ({
  cardTokenizer: new GatewayCardTokenizer(
    env.paymentGatewayUrl,
    env.paymentGatewayPublicKey,
    `${env.apiBaseUrl}/payment-gateway/tokenization-key`
  ),
  newIdempotencyKey: () => crypto.randomUUID(),
  today: () => new Date()
});

/** Composition root of the state. The checkout is restored from storage, so a refresh resumes it */
export function makeStore({ preloadedState, extra }: StoreOptions = {}) {
  const checkout = loadCheckout();
  const store = configureStore({
    reducer: rootReducer,
    preloadedState: { ...(checkout ? { checkout } : {}), ...preloadedState },
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({ thunk: { extraArgument: { ...defaultExtra(), ...extra } } })
        .prepend(checkoutPersistence.middleware)
        .concat(baseApi.middleware)
  });
  setupListeners(store.dispatch);
  return store;
}

export type AppStore = ReturnType<typeof makeStore>;
