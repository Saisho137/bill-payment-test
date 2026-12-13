import { describe, expect, it } from '@jest/globals';

import { makeStore } from '@/app/store';

import { testExtra } from '../../../test/render';

import {
  loadCheckout,
  PROGRESS_KEY,
  PROGRESS_TTL_MS,
  saveCheckout,
  SENSITIVE_KEY,
  SENSITIVE_TTL_MS
} from './checkout.persistence';
import {
  checkoutReset,
  checkoutStarted,
  detailsSaved,
  initialCheckoutState
} from './checkout.slice';

const NOW = 1_000_000;
const state = {
  ...initialCheckoutState,
  productId: 'p-1',
  quantity: 2,
  idempotencyKey: 'k-1',
  customer: {
    email: 'ana@example.com',
    fullName: 'Ana Pérez',
    phone: '3001234567',
    legalIdType: 'CC' as const,
    legalId: '1'
  },
  customerId: 'c-1',
  card: {
    token: 'tok_1',
    brand: 'VISA' as const,
    lastFour: '4242',
    holder: 'ANA',
    expiry: '12/29',
    installments: 1
  }
};

describe('checkout persistence', () => {
  it('keeps progress in localStorage and personal data in sessionStorage, never card numbers', () => {
    saveCheckout(state, NOW);

    const progress = localStorage.getItem(PROGRESS_KEY) ?? '';
    const sensitive = sessionStorage.getItem(SENSITIVE_KEY) ?? '';
    expect(progress).toContain('k-1');
    expect(progress).not.toContain('ana@example.com');
    expect(sensitive).toContain('ana@example.com');
    expect(sensitive).not.toMatch(/4242424242424242|"cvc"/);
    expect(loadCheckout(NOW)).toEqual(state);
  });

  it('restores only the progress when the tab data is gone', () => {
    saveCheckout(state, NOW);
    sessionStorage.clear();

    expect(loadCheckout(NOW)).toMatchObject({
      productId: 'p-1',
      idempotencyKey: 'k-1',
      customer: null,
      card: null
    });
  });

  it('expires personal data sooner than the progress', () => {
    saveCheckout(state, NOW);

    expect(loadCheckout(NOW + SENSITIVE_TTL_MS + 1)).toMatchObject({
      idempotencyKey: 'k-1',
      customer: null
    });
    expect(loadCheckout(NOW + PROGRESS_TTL_MS + 1)).toBeUndefined();
    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
  });

  it('clears both storages when there is no checkout', () => {
    saveCheckout(state, NOW);
    saveCheckout(initialCheckoutState, NOW);

    expect(localStorage.getItem(PROGRESS_KEY)).toBeNull();
    expect(sessionStorage.getItem(SENSITIVE_KEY)).toBeNull();
  });

  it.each([
    ['corrupted JSON', '{not json'],
    ['a missing date', JSON.stringify({ data: { productId: 'p' } })],
    ['a missing product', JSON.stringify({ savedAt: NOW, data: { quantity: 1 } })]
  ])('ignores %s', (_case, raw) => {
    localStorage.setItem(PROGRESS_KEY, raw);

    expect(loadCheckout(NOW)).toBeUndefined();
  });

  it('is wired to the store: every checkout action is saved and restored on start', () => {
    const store = makeStore({ extra: testExtra() });
    store.dispatch(checkoutStarted({ productId: 'p-9', quantity: 4 }));
    store.dispatch(
      detailsSaved({
        customer: state.customer,
        customerId: 'c-1',
        delivery: {
          addressLine: 'Calle 1',
          city: 'Cali',
          region: 'Valle del Cauca',
          postalCode: ''
        },
        card: state.card
      })
    );

    expect(makeStore({ extra: testExtra() }).getState().checkout).toMatchObject({
      productId: 'p-9',
      customerId: 'c-1'
    });

    store.dispatch(checkoutReset());
    expect(makeStore({ extra: testExtra() }).getState().checkout).toEqual(initialCheckoutState);
  });
});
