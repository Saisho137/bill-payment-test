import { describe, expect, it } from '@jest/globals';

import {
  checkoutReset,
  checkoutSlice,
  checkoutStarted,
  selectCheckoutProductId,
  selectCheckoutQuantity
} from './checkout.slice';

const reduce = checkoutSlice.reducer;

describe('checkout slice', () => {
  it('starts empty', () => {
    expect(reduce(undefined, { type: 'init' })).toEqual({ productId: null, quantity: 1 });
  });

  it('records the product and quantity chosen on the product page', () => {
    const state = reduce(undefined, checkoutStarted({ productId: 'p-1', quantity: 3 }));

    expect(selectCheckoutProductId({ checkout: state })).toBe('p-1');
    expect(selectCheckoutQuantity({ checkout: state })).toBe(3);
  });

  it('resets', () => {
    const started = reduce(undefined, checkoutStarted({ productId: 'p-1', quantity: 3 }));

    expect(reduce(started, checkoutReset())).toEqual({ productId: null, quantity: 1 });
  });
});
