import { describe, expect, it, jest } from '@jest/globals';

import { makeStore } from '@/app/store';
import { TokenizationError } from '@/domain/card/card-tokenizer';

import { json, mockApi } from '../../../test/api-mock';
import { aTransaction, readyCheckout, validForm } from '../../../test/checkout.fixtures';
import { fakeTokenizer, testExtra } from '../../../test/render';

import { saveCheckout } from './checkout.persistence';
import { checkoutStarted, initialCheckoutState } from './checkout.slice';
import { payCheckout, recoverPayment, submitCheckoutDetails } from './checkout.thunks';

const consent = {
  acceptanceToken: 'acc',
  personalAuthToken: 'per',
  expectedTotalInCents: 36_240_000
};

const storeWith = (checkout = {}, extra = {}) =>
  makeStore({
    preloadedState: { checkout: { ...readyCheckout, ...checkout } },
    extra: testExtra(extra)
  });

describe('submitCheckoutDetails', () => {
  it('registers the customer and tokenizes the card in parallel, keeping only the token', async () => {
    const fetchMock = mockApi({ 'POST /customers': () => json({ id: 'c-77' }, 201) });
    const tokenizer = fakeTokenizer();
    const store = makeStore({ extra: testExtra({ cardTokenizer: tokenizer }) });
    store.dispatch(checkoutStarted({ productId: 'p-1', quantity: 1 }));

    const result = await store.dispatch(submitCheckoutDetails(validForm()));

    expect(result.meta.requestStatus).toBe('fulfilled');
    expect(tokenizer.tokenize).toHaveBeenCalledWith({
      number: '4242 4242 4242 4242',
      cvc: '123',
      expMonth: '12',
      expYear: '29',
      holder: 'ANA PEREZ'
    });
    const registered = JSON.parse(await (fetchMock.mock.calls[0]?.[0] as Request).text()) as object;
    expect(registered).toEqual({
      email: 'ana@example.com',
      fullName: 'Ana Pérez',
      phone: '3001234567',
      legalIdType: 'CC',
      legalId: '1020304050'
    });
    const { checkout } = store.getState();
    expect(checkout).toMatchObject({
      customerId: 'c-77',
      card: { token: 'tok_test_123', lastFour: '4242', expiry: '12/29' }
    });
    expect(JSON.stringify(checkout)).not.toMatch(/4242 4242|"cvc"/);
  });

  it('returns field errors without calling anything when the form is invalid', async () => {
    const fetchMock = mockApi({});
    const form = validForm();

    const result = await makeStore({ extra: testExtra() }).dispatch(
      submitCheckoutDetails({ ...form, card: { ...form.card, cvc: '1' } })
    );

    expect(result.payload).toEqual({ fieldErrors: { cardCvc: expect.any(String) } });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('puts card rejections on the field they point at, or on the form otherwise', async () => {
    mockApi({ 'POST /customers': () => json({ id: 'c-1' }, 201) });
    const tokenizer = fakeTokenizer();
    tokenizer.tokenize
      .mockRejectedValueOnce(new TokenizationError('Revisa el código', 'cardCvc'))
      .mockRejectedValueOnce(new TokenizationError('Sin conexión'));
    const store = makeStore({ extra: testExtra({ cardTokenizer: tokenizer }) });

    const onField = await store.dispatch(submitCheckoutDetails(validForm()));
    const onForm = await store.dispatch(submitCheckoutDetails(validForm()));

    expect(onField.payload).toEqual({ fieldErrors: { cardCvc: 'Revisa el código' } });
    expect(onForm.payload).toEqual({ message: 'Sin conexión' });
  });

  describe('with a payment attempt still pending', () => {
    const pending = { idempotencyKey: 'k-1', submission: 'idle' as const };

    it('drops the key only after the API confirms the payment never arrived', async () => {
      const fetchMock = mockApi({
        'GET /transactions': () =>
          json({ status: 404, code: 'TRANSACTION_NOT_FOUND', detail: 'x' }, 404),
        'POST /customers': () => json({ id: 'c-1' }, 201)
      });
      const store = storeWith(pending);

      const result = await store.dispatch(submitCheckoutDetails(validForm()));

      expect(result.meta.requestStatus).toBe('fulfilled');
      const lookup = fetchMock.mock.calls[0]?.[0] as Request;
      expect(lookup.headers.get('Idempotency-Key')).toBe('k-1');
      expect(store.getState().checkout.idempotencyKey).toBeNull();
    });

    it('shows the registered payment instead of starting a new one', async () => {
      const tokenizer = fakeTokenizer();
      mockApi({ 'GET /transactions': () => json(aTransaction({ id: 'tx-5' })) });
      const store = storeWith(pending, { cardTokenizer: tokenizer });

      const result = await store.dispatch(submitCheckoutDetails(validForm()));

      expect(result.payload).toEqual({ transactionId: 'tx-5' });
      expect(tokenizer.tokenize).not.toHaveBeenCalled();
      expect(store.getState().checkout).toMatchObject({
        idempotencyKey: 'k-1',
        transactionId: 'tx-5'
      });
    });

    it('keeps the key when the lookup fails', async () => {
      mockApi({
        'GET /transactions': () => json({ status: 500, code: 'UNEXPECTED_ERROR', detail: 'x' }, 500)
      });
      const store = storeWith(pending);

      const result = await store.dispatch(submitCheckoutDetails(validForm()));

      expect(result.payload).toEqual({ message: expect.stringContaining('pago anterior') });
      expect(store.getState().checkout.idempotencyKey).toBe('k-1');
    });
  });

  it.each([
    [{ status: 422, code: 'INVALID_CUSTOMER', detail: 'x' }, 'Revisa tus datos personales'],
    [{ status: 500, code: 'UNEXPECTED_ERROR', detail: 'x' }, 'No pudimos guardar tus datos']
  ])('explains customer registration failures (%#)', async (problem, message) => {
    mockApi({ 'POST /customers': () => json(problem, problem.status) });

    const result = await makeStore({ extra: testExtra() }).dispatch(
      submitCheckoutDetails(validForm())
    );

    expect((result.payload as { message: string }).message).toContain(message);
  });
});

describe('payCheckout', () => {
  it('persists a new idempotency key before paying and registers the transaction', async () => {
    let keyWhenRequested: string | null = null;
    const fetchMock = mockApi({
      'POST /transactions': () => {
        keyWhenRequested = localStorage.getItem('checkout:progress:v1');
        return json(aTransaction(), 201);
      }
    });
    const store = storeWith();

    const result = await store.dispatch(payCheckout(consent));

    expect(result.payload).toMatchObject({ id: 'tx-1' });
    expect(keyWhenRequested).toContain('6f1c2a4e-3b5d-4c7e-9f10-1a2b3c4d5e6f');
    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(request.headers.get('Idempotency-Key')).toBe('6f1c2a4e-3b5d-4c7e-9f10-1a2b3c4d5e6f');
    expect(JSON.parse(await request.text())).toMatchObject({
      customerId: 'c-1',
      delivery: { recipientName: 'Ana Pérez', phone: '3001234567', city: 'Medellín' },
      payment: { cardToken: 'tok_1', installments: 2 },
      acceptanceToken: 'acc',
      expectedTotalInCents: 36_240_000
    });
    expect(store.getState().checkout).toMatchObject({
      transactionId: 'tx-1',
      submission: 'submitted'
    });
  });

  it('reuses the existing key on a retry and sends the postal code when present', async () => {
    const fetchMock = mockApi({ 'POST /transactions': () => json(aTransaction(), 201) });
    const store = storeWith({
      idempotencyKey: 'existing-key',
      delivery: { ...readyCheckout.delivery, postalCode: '050021' }
    });

    await store.dispatch(payCheckout(consent));

    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(request.headers.get('Idempotency-Key')).toBe('existing-key');
    expect(JSON.parse(await request.text())).toMatchObject({ delivery: { postalCode: '050021' } });
  });

  it('joins an unfinished attempt another tab persisted for the same product and quantity', async () => {
    const fetchMock = mockApi({ 'POST /transactions': () => json(aTransaction(), 201) });
    const store = storeWith();
    saveCheckout({
      ...initialCheckoutState,
      productId: readyCheckout.productId,
      quantity: readyCheckout.quantity,
      idempotencyKey: 'other-tab-key',
      submission: 'submitting'
    });

    await store.dispatch(payCheckout(consent));

    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(request.headers.get('Idempotency-Key')).toBe('other-tab-key');
  });

  it.each([
    ['another product', { productId: 'p-other' }],
    ['another quantity', { quantity: 3 }],
    ['an attempt that is already registered', { transactionId: 'tx-old' }]
  ])('does not reuse the key of %s', async (_case, persisted) => {
    const fetchMock = mockApi({ 'POST /transactions': () => json(aTransaction(), 201) });
    const store = storeWith();
    saveCheckout({
      ...initialCheckoutState,
      productId: readyCheckout.productId,
      idempotencyKey: 'other-tab-key',
      ...persisted
    });

    await store.dispatch(payCheckout(consent));

    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(request.headers.get('Idempotency-Key')).toBe('6f1c2a4e-3b5d-4c7e-9f10-1a2b3c4d5e6f');
  });

  it('keeps the key after a network failure (retrying is safe)', async () => {
    jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    const store = storeWith();

    const result = await store.dispatch(payCheckout(consent));

    expect(result.payload).toMatchObject({ code: 'NETWORK_ERROR', discarded: false });
    expect(store.getState().checkout).toMatchObject({
      idempotencyKey: '6f1c2a4e-3b5d-4c7e-9f10-1a2b3c4d5e6f',
      submission: 'idle'
    });
  });

  it('discards the attempt when the request itself is no longer valid', async () => {
    mockApi({
      'POST /transactions': () => json({ status: 409, code: 'QUOTE_CHANGED', detail: 'x' }, 409)
    });
    const store = storeWith();

    const result = await store.dispatch(payCheckout(consent));

    expect(result.payload).toMatchObject({ code: 'QUOTE_CHANGED', discarded: true });
    expect(store.getState().checkout.idempotencyKey).toBeNull();
  });

  it('follows the first request when the API says it is still in progress', async () => {
    mockApi({
      'POST /transactions': () =>
        json({ status: 409, code: 'REQUEST_IN_PROGRESS', detail: 'x' }, 409),
      'GET /transactions': () => json(aTransaction({ id: 'tx-first' }))
    });

    const result = await storeWith().dispatch(payCheckout(consent));

    expect(result.payload).toMatchObject({ id: 'tx-first' });
  });

  it('follows the payment registered under a key that was reused with another body', async () => {
    mockApi({
      'POST /transactions': () =>
        json({ status: 422, code: 'IDEMPOTENCY_KEY_REUSED', detail: 'x' }, 422),
      'GET /transactions': () => json(aTransaction({ id: 'tx-first' }))
    });
    const store = storeWith({ idempotencyKey: 'k-1' });

    const result = await store.dispatch(payCheckout(consent));

    expect(result.payload).toMatchObject({ id: 'tx-first' });
    expect(store.getState().checkout).toMatchObject({ transactionId: 'tx-first' });
  });

  it('fails when the request is in progress but cannot be found yet', async () => {
    mockApi({
      'POST /transactions': () =>
        json({ status: 409, code: 'REQUEST_IN_PROGRESS', detail: 'x' }, 409),
      'GET /transactions': () =>
        json({ status: 404, code: 'TRANSACTION_NOT_FOUND', detail: 'x' }, 404)
    });

    const result = await storeWith().dispatch(payCheckout(consent));

    expect(result.payload).toMatchObject({ code: 'REQUEST_IN_PROGRESS', discarded: false });
  });

  it('refuses to pay an incomplete checkout', async () => {
    const result = await storeWith({ card: null }).dispatch(payCheckout(consent));

    expect(result.payload).toMatchObject({ code: 'INCOMPLETE_CHECKOUT' });
  });
});

describe('recoverPayment', () => {
  it('does nothing without a pending key', async () => {
    expect((await storeWith().dispatch(recoverPayment())).payload).toBeNull();
  });

  it('continues with the transaction registered under the key', async () => {
    const fetchMock = mockApi({ 'GET /transactions': () => json(aTransaction({ id: 'tx-9' })) });
    const store = storeWith({ idempotencyKey: 'k-1', submission: 'submitting' });

    await store.dispatch(recoverPayment());

    // The key travels in a header, never in the URL
    const request = fetchMock.mock.calls[0]?.[0] as Request;
    expect(request.headers.get('Idempotency-Key')).toBe('k-1');
    expect(new URL(request.url).search).toBe('');

    expect(store.getState().checkout).toMatchObject({
      transactionId: 'tx-9',
      submission: 'submitted'
    });
  });

  it('allows a safe retry when the payment never reached the API', async () => {
    mockApi({
      'GET /transactions': () =>
        json({ status: 404, code: 'TRANSACTION_NOT_FOUND', detail: 'x' }, 404)
    });
    const store = storeWith({ idempotencyKey: 'k-1', submission: 'submitting' });

    expect((await store.dispatch(recoverPayment())).payload).toBeNull();
    expect(store.getState().checkout).toMatchObject({ idempotencyKey: 'k-1', submission: 'idle' });
  });

  it('reports other lookup failures', async () => {
    mockApi({
      'GET /transactions': () => json({ status: 500, code: 'UNEXPECTED_ERROR', detail: 'x' }, 500)
    });

    const store = storeWith({ idempotencyKey: 'k-1', submission: 'submitting' });

    const result = await store.dispatch(recoverPayment());

    expect(result.meta.requestStatus).toBe('rejected');
    // Never stuck loading, and the key survives so a retry cannot pay twice
    expect(store.getState().checkout).toMatchObject({ idempotencyKey: 'k-1', submission: 'idle' });
  });
});
