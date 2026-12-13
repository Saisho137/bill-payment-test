import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export interface CheckoutState {
  readonly productId: string | null;
  readonly quantity: number;
}

const initialState: CheckoutState = { productId: null, quantity: 1 };

/** Checkout flow state (Flux): the product page starts it; later steps extend it */
export const checkoutSlice = createSlice({
  name: 'checkout',
  initialState,
  reducers: {
    checkoutStarted: (_state, action: PayloadAction<{ productId: string; quantity: number }>) => ({
      productId: action.payload.productId,
      quantity: action.payload.quantity
    }),
    checkoutReset: () => initialState
  },
  selectors: {
    selectCheckoutProductId: (state) => state.productId,
    selectCheckoutQuantity: (state) => state.quantity
  }
});

export const { checkoutStarted, checkoutReset } = checkoutSlice.actions;
export const { selectCheckoutProductId, selectCheckoutQuantity } = checkoutSlice.selectors;
