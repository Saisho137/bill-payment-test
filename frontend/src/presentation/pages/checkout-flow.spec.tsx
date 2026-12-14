import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { routes } from '@/app/router';
import { TokenizationError } from '@/domain/card/card-tokenizer';

import { json, mockApi } from '../../../test/api-mock';
import { aProduct } from '../../../test/builders';
import {
  acceptanceTokens,
  aQuote,
  aTransaction,
  PRODUCT_ID,
  readyCheckout
} from '../../../test/checkout.fixtures';
import { fakeTokenizer, renderRoutes } from '../../../test/render';

const product = aProduct({ id: PRODUCT_ID });
const catalog = () => json([product]);

const fillDetails = async () => {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Correo electrónico'), 'ana@example.com');
  await user.type(screen.getByLabelText('Nombre completo'), 'Ana Pérez');
  await user.type(screen.getByLabelText('Celular'), '3001234567');
  await user.type(screen.getByLabelText('Número de documento'), '1020304050');
  await user.type(screen.getByLabelText('Dirección'), 'Calle 10 # 43-12');
  await user.type(screen.getByLabelText('Ciudad'), 'Medellín');
  await user.selectOptions(screen.getByLabelText('Departamento'), 'Antioquia');
  await user.type(screen.getByLabelText('Número de la tarjeta'), '4242424242424242');
  await user.type(screen.getByLabelText('Nombre en la tarjeta'), 'ANA PEREZ');
  await user.type(screen.getByLabelText('Vencimiento'), '1229');
  await user.type(screen.getByLabelText('Código de seguridad'), '123');
  await user.click(screen.getByRole('button', { name: 'Continuar al resumen' }));
};

const ready = { preloadedState: { checkout: readyCheckout } };

afterEach(() => {
  jest.useRealTimers();
});

describe('Step 2: card and delivery details', () => {
  it('opens over the catalog, saves the details and continues to the summary', async () => {
    mockApi({
      'GET /products': catalog,
      'POST /customers': () => json({ id: 'c-1' }, 201),
      'GET /checkout/quote': () => json(aQuote()),
      'GET /payment-gateway/acceptance-tokens': () => json(acceptanceTokens)
    });
    const { router, store } = renderRoutes(routes, { path: `/checkout/${PRODUCT_ID}/details` });

    const details = await screen.findByRole('dialog', { name: 'Paga con tu tarjeta' });
    await waitFor(() => expect(details).toHaveAccessibleDescription(`${product.name} · 1 unidad`));
    expect(store.getState().checkout.productId).toBe(PRODUCT_ID);
    await fillDetails();

    await waitFor(() =>
      expect(router.state.location.pathname).toBe(`/checkout/${PRODUCT_ID}/summary`)
    );
    expect(store.getState().checkout.card).toMatchObject({ token: 'tok_test_123' });
  });

  it('shows validation errors without leaving the step', async () => {
    mockApi({ 'GET /products': catalog });
    renderRoutes(routes, { path: `/checkout/${PRODUCT_ID}/details` });

    await userEvent.click(await screen.findByRole('button', { name: 'Continuar al resumen' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Revisa los campos marcados.');
    expect(screen.getByLabelText('Correo electrónico')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Correo electrónico')).toHaveFocus();
  });

  it('treats a product that is not in the catalog as a broken link', async () => {
    mockApi({ 'GET /products': catalog });
    const { store } = renderRoutes(routes, { path: '/checkout/no-such-product/details' });

    expect(
      await screen.findByRole('heading', { name: 'No encontramos esta página' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(store.getState().checkout.productId).toBeNull();
  });

  it('shows the previous payment instead of starting another when it was registered', async () => {
    mockApi({
      'GET /products': catalog,
      'GET /transactions': () => json(aTransaction({ id: 'tx-8' })),
      'GET /transactions/tx-8': () => json(aTransaction({ id: 'tx-8' }))
    });
    const tokenizer = fakeTokenizer();
    const { router } = renderRoutes(routes, {
      path: `/checkout/${PRODUCT_ID}/details`,
      store: {
        preloadedState: {
          checkout: {
            ...readyCheckout,
            customer: null,
            delivery: null,
            card: null,
            idempotencyKey: 'k-1'
          }
        },
        extra: { cardTokenizer: tokenizer }
      }
    });

    await screen.findByRole('dialog');
    await fillDetails();

    await waitFor(() => expect(router.state.location.pathname).toBe('/checkout/status/tx-8'));
    expect(tokenizer.tokenize).not.toHaveBeenCalled();
  });

  it('shows the card rejection from the gateway on the card field', async () => {
    mockApi({ 'GET /products': catalog, 'POST /customers': () => json({ id: 'c-1' }, 201) });
    const tokenizer = fakeTokenizer();
    tokenizer.tokenize.mockRejectedValue(new TokenizationError('No aceptada', 'cardNumber'));
    renderRoutes(routes, {
      path: `/checkout/${PRODUCT_ID}/details`,
      store: { extra: { cardTokenizer: tokenizer } }
    });

    await screen.findByRole('dialog');
    await fillDetails();

    expect(await screen.findByText('No aceptada')).toBeInTheDocument();
    expect(screen.getByLabelText('Número de la tarjeta')).toHaveAccessibleDescription(
      expect.stringContaining('No aceptada')
    );
  });

  it('shows the message of a failed registration', async () => {
    mockApi({
      'GET /products': catalog,
      'POST /customers': () => json({ status: 500, code: 'X', detail: 'x' }, 500)
    });
    renderRoutes(routes, { path: `/checkout/${PRODUCT_ID}/details` });

    await screen.findByRole('dialog');
    await fillDetails();

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos guardar tus datos');
  });

  it('goes back to the catalog when closed', async () => {
    mockApi({ 'GET /products': catalog });
    const { router } = renderRoutes(routes, { path: `/checkout/${PRODUCT_ID}/details` });

    await userEvent.click(await screen.findByRole('button', { name: 'Cerrar' }));

    expect(router.state.location.pathname).toBe('/');
  });
});

describe('Step 3: summary', () => {
  it('sends incomplete checkouts back to the right step', async () => {
    mockApi({ 'GET /products': catalog });
    const { router } = renderRoutes(routes, { path: `/checkout/${PRODUCT_ID}/summary` });
    await waitFor(() => expect(router.state.location.pathname).toBe('/'));

    const partial = renderRoutes(routes, {
      path: `/checkout/${PRODUCT_ID}/summary`,
      store: { preloadedState: { checkout: { ...readyCheckout, card: null } } }
    });
    await waitFor(() =>
      expect(partial.router.state.location.pathname).toBe(`/checkout/${PRODUCT_ID}/details`)
    );
  });

  it('pays with both consents and goes to the status step', async () => {
    mockApi({
      'GET /products': catalog,
      'GET /checkout/quote': () => json(aQuote()),
      'GET /payment-gateway/acceptance-tokens': () => json(acceptanceTokens),
      'POST /transactions': () => json(aTransaction(), 201),
      'GET /transactions/tx-1': () => json(aTransaction())
    });
    const { router } = renderRoutes(routes, {
      path: `/checkout/${PRODUCT_ID}/summary`,
      store: ready
    });

    const sheet = await screen.findByRole('dialog', { name: 'Resumen de tu pago' });
    expect(sheet).toHaveAttribute('data-variant', 'sheet');
    await screen.findByText('Total a pagar');
    await userEvent.click(screen.getByRole('checkbox', { name: /términos/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /datos personales/ }));
    const pay = within(sheet).getByRole('button', { name: /^Pagar \$/ });
    await waitFor(() => expect(pay).toBeEnabled());
    await userEvent.click(pay);

    await waitFor(() => expect(router.state.location.pathname).toBe('/checkout/status/tx-1'));
  });

  it('explains a refused payment and refreshes the total when it changed', async () => {
    let quotes = 0;
    mockApi({
      'GET /products': catalog,
      'GET /checkout/quote': () => {
        quotes += 1;
        return json(aQuote());
      },
      'GET /payment-gateway/acceptance-tokens': () => json(acceptanceTokens),
      'POST /transactions': () => json({ status: 409, code: 'QUOTE_CHANGED', detail: 'x' }, 409)
    });
    renderRoutes(routes, { path: `/checkout/${PRODUCT_ID}/summary`, store: ready });

    await screen.findByText('Total a pagar');
    await userEvent.click(screen.getByRole('checkbox', { name: /términos/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /datos personales/ }));
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /^Pagar \$/ })
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('El total cambió');
    await waitFor(() => expect(quotes).toBe(2));
  });

  it('shows the quote error and can go back to edit the details', async () => {
    mockApi({
      'GET /products': catalog,
      'GET /checkout/quote': () => json({ status: 500, code: 'X', detail: 'x' }, 500),
      'GET /payment-gateway/acceptance-tokens': () => json(acceptanceTokens)
    });
    const { router } = renderRoutes(routes, {
      path: `/checkout/${PRODUCT_ID}/summary`,
      store: ready
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos calcular el total');
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(router.state.location.pathname).toBe('/');
  });

  it('edits the details from the summary', async () => {
    mockApi({
      'GET /products': catalog,
      'GET /checkout/quote': () => json(aQuote()),
      'GET /payment-gateway/acceptance-tokens': () => json(acceptanceTokens)
    });
    const { router } = renderRoutes(routes, {
      path: `/checkout/${PRODUCT_ID}/summary`,
      store: ready
    });

    await userEvent.click(await screen.findByRole('button', { name: 'Editar datos o tarjeta' }));

    expect(router.state.location.pathname).toBe(`/checkout/${PRODUCT_ID}/details`);
    expect(await screen.findByLabelText('Correo electrónico')).toHaveValue('ana@example.com');
  });

  it('recovers a payment interrupted by a refresh', async () => {
    mockApi({
      'GET /products': catalog,
      'GET /checkout/quote': () => json(aQuote()),
      'GET /payment-gateway/acceptance-tokens': () => json(acceptanceTokens),
      'GET /transactions': () => json(aTransaction({ id: 'tx-7' })),
      'GET /transactions/tx-7': () => json(aTransaction({ id: 'tx-7' }))
    });
    const { router } = renderRoutes(routes, {
      path: `/checkout/${PRODUCT_ID}/summary`,
      store: {
        preloadedState: {
          checkout: { ...readyCheckout, idempotencyKey: 'k-1', submission: 'submitting' }
        }
      }
    });

    await waitFor(() => expect(router.state.location.pathname).toBe('/checkout/status/tx-7'));
  });

  describe('after the tab was closed mid-payment (card and personal data are gone)', () => {
    const reopened = {
      preloadedState: {
        checkout: {
          ...readyCheckout,
          customer: null,
          customerId: null,
          delivery: null,
          card: null,
          idempotencyKey: 'k-1',
          submission: 'submitting' as const
        }
      }
    };

    it('goes to the registered payment instead of the details form', async () => {
      let answerLookup: () => void = () => undefined;
      mockApi({
        'GET /products': catalog,
        'GET /transactions': () =>
          new Promise<Response>((resolve) => {
            answerLookup = () => resolve(json(aTransaction({ id: 'tx-7' })));
          }),
        'GET /transactions/tx-7': () => json(aTransaction({ id: 'tx-7' }))
      });
      const { router } = renderRoutes(routes, {
        path: `/checkout/${PRODUCT_ID}/summary`,
        store: reopened
      });

      // Waits on the summary while checking: no redirect to a form that would pay again
      expect(await screen.findByText('Verificando tu pago')).toBeInTheDocument();
      expect(router.state.location.pathname).toBe(`/checkout/${PRODUCT_ID}/summary`);
      answerLookup();
      await waitFor(() => expect(router.state.location.pathname).toBe('/checkout/status/tx-7'));
    });

    it('asks for the details again, keeping the key, when the payment never arrived', async () => {
      mockApi({
        'GET /products': catalog,
        'GET /transactions': () =>
          json({ status: 404, code: 'TRANSACTION_NOT_FOUND', detail: 'x' }, 404)
      });
      const { router, store } = renderRoutes(routes, {
        path: `/checkout/${PRODUCT_ID}/summary`,
        store: reopened
      });

      await waitFor(() =>
        expect(router.state.location.pathname).toBe(`/checkout/${PRODUCT_ID}/details`)
      );
      expect(store.getState().checkout).toMatchObject({
        idempotencyKey: 'k-1',
        submission: 'idle'
      });
    });
  });

  it('unblocks the Pay button with a message when the recovery lookup fails', async () => {
    mockApi({
      'GET /products': catalog,
      'GET /checkout/quote': () => json(aQuote()),
      'GET /payment-gateway/acceptance-tokens': () => json(acceptanceTokens),
      'GET /transactions': () => json({ status: 500, code: 'UNEXPECTED_ERROR', detail: 'x' }, 500)
    });
    const { store } = renderRoutes(routes, {
      path: `/checkout/${PRODUCT_ID}/summary`,
      store: {
        preloadedState: {
          checkout: { ...readyCheckout, idempotencyKey: 'k-1', submission: 'submitting' }
        }
      }
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos confirmar');
    expect(store.getState().checkout).toMatchObject({ idempotencyKey: 'k-1', submission: 'idle' });
    expect(
      within(screen.getByRole('dialog')).getByRole('button', { name: /^Pagar \$/ })
    ).not.toHaveAttribute('aria-busy');
  });
});

describe('Steps 4 and 5: status and back to the store', () => {
  it('polls until approved, then returns to the refreshed catalog after the countdown', async () => {
    // Timers run on their own; the countdown is then fast-forwarded
    jest.useFakeTimers({ advanceTimers: true });
    let polls = 0;
    let catalogs = 0;
    mockApi({
      'GET /products': () => {
        catalogs += 1;
        return catalog();
      },
      'GET /transactions/tx-1': () => {
        polls += 1;
        return json(aTransaction({ status: polls < 2 ? 'PENDING' : 'APPROVED' }));
      }
    });
    const { router, store } = renderRoutes(routes, {
      path: '/checkout/status/tx-1',
      store: {
        preloadedState: {
          checkout: { ...readyCheckout, transactionId: 'tx-1', submission: 'submitted' }
        }
      }
    });

    expect(
      await screen.findByRole('heading', { name: 'Estamos procesando tu pago' })
    ).toBeInTheDocument();
    expect(
      await screen.findByRole(
        'heading',
        { name: '¡Listo! Tu pago fue aprobado' },
        { timeout: 4_000 }
      )
    ).toBeInTheDocument();
    // The ticking number is hidden from screen readers, which get one stable sentence
    expect(screen.getByText(/Te llevaremos a la tienda en \d+ s\./)).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    expect(screen.getByText('Te llevaremos a la tienda en 10 segundos.')).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(11_000);
    });

    await waitFor(() => expect(router.state.location.pathname).toBe('/'));
    expect(store.getState().checkout.productId).toBeNull();
    await waitFor(() => expect(catalogs).toBeGreaterThanOrEqual(2));
  }, 15_000);

  it('lets the customer stay on the result', async () => {
    mockApi({
      'GET /products': catalog,
      'GET /transactions/tx-1': () => json(aTransaction({ status: 'APPROVED' }))
    });
    const { router } = renderRoutes(routes, { path: '/checkout/status/tx-1' });

    await userEvent.click(await screen.findByRole('button', { name: 'Quedarme aquí' }));
    expect(screen.queryByText(/Te llevaremos/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Volver a la tienda' }));

    expect(router.state.location.pathname).toBe('/');
  });

  it('offers another card after a decline', async () => {
    mockApi({
      'GET /products': catalog,
      'GET /transactions/tx-1': () =>
        json(aTransaction({ status: 'DECLINED', statusReason: 'Rechazada' }))
    });
    const { router, store } = renderRoutes(routes, {
      path: '/checkout/status/tx-1',
      store: {
        preloadedState: {
          checkout: { ...readyCheckout, transactionId: 'tx-1', submission: 'submitted' }
        }
      }
    });

    await userEvent.click(await screen.findByRole('button', { name: 'Intentar con otra tarjeta' }));

    expect(router.state.location.pathname).toBe(`/checkout/${PRODUCT_ID}/details`);
    expect(store.getState().checkout).toMatchObject({
      card: null,
      transactionId: null,
      customerId: 'c-1'
    });
  });

  it('handles an unknown transaction without polling it again', async () => {
    jest.useFakeTimers({ advanceTimers: true });
    let lookups = 0;
    mockApi({
      'GET /products': catalog,
      'GET /transactions/unknown': () => {
        lookups += 1;
        return json({ status: 404, code: 'TRANSACTION_NOT_FOUND', detail: 'x' }, 404);
      }
    });
    const { router } = renderRoutes(routes, { path: '/checkout/status/unknown' });

    const back = await screen.findByRole('button', { name: 'Volver a la tienda' });
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(lookups).toBe(1);
    await userEvent.click(back);

    expect(router.state.location.pathname).toBe('/');
  });

  it('keeps showing the payment when a single poll fails', async () => {
    jest.useFakeTimers({ advanceTimers: true });
    let polls = 0;
    mockApi({
      'GET /products': catalog,
      'GET /transactions/tx-1': () => {
        polls += 1;
        return polls === 2 ? json({ status: 502 }, 502) : json(aTransaction());
      }
    });
    renderRoutes(routes, { path: '/checkout/status/tx-1' });

    expect(
      await screen.findByRole('heading', { name: 'Estamos procesando tu pago' })
    ).toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(1_600);
    });
    await waitFor(() => expect(polls).toBeGreaterThanOrEqual(2));
    act(() => {
      jest.advanceTimersByTime(1_600);
    });
    await waitFor(() => expect(polls).toBeGreaterThanOrEqual(3));

    expect(screen.getByRole('heading', { name: 'Estamos procesando tu pago' })).toBeInTheDocument();
    expect(screen.queryByText('No encontramos esta transacción')).not.toBeInTheDocument();
  });
});
