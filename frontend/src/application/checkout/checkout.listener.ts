import { createListenerMiddleware, isAnyOf } from '@reduxjs/toolkit';

import type { RootState } from '../root-reducer';

import { saveCheckout } from './checkout.persistence';
import { checkoutSlice } from './checkout.slice';

const checkoutActions = Object.values(checkoutSlice.actions);

/** Persists the checkout after every checkout action (synchronously, before any request) */
export const checkoutPersistence = createListenerMiddleware();

checkoutPersistence.startListening({
  matcher: isAnyOf(...(checkoutActions as [(typeof checkoutActions)[number]])),
  effect: (_action, api) => {
    saveCheckout((api.getState() as RootState).checkout);
  }
});
