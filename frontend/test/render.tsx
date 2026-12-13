import { jest } from '@jest/globals';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';

import { makeStore, type StoreOptions } from '@/app/store';
import type { CardTokenizer } from '@/infrastructure/gateway/card-tokenizer';

/** Tokenizer double: never calls the gateway */
export const fakeTokenizer = (): CardTokenizer & {
  tokenize: jest.Mock<CardTokenizer['tokenize']>;
} => ({
  tokenize: jest.fn<CardTokenizer['tokenize']>(() =>
    Promise.resolve({ token: 'tok_test_123', brand: 'VISA' as const, lastFour: '4242' })
  )
});

export const testExtra = (overrides: StoreOptions['extra'] = {}) => ({
  cardTokenizer: fakeTokenizer(),
  newIdempotencyKey: () => '6f1c2a4e-3b5d-4c7e-9f10-1a2b3c4d5e6f',
  today: () => new Date('2026-12-13T10:00:00.000Z'),
  ...overrides
});

/** Renders routes with a real store and an in-memory router (no browser history needed) */
interface RenderOptions {
  readonly path?: string;
  readonly store?: StoreOptions;
}

export function renderRoutes(
  routes: RouteObject[],
  { path = '/', store: options = {} }: RenderOptions = {}
) {
  const store = makeStore({ ...options, extra: testExtra(options.extra) });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <Provider store={store}>
      <RouterProvider router={router} />
    </Provider>
  );
  return { ...view, store, router };
}

export const renderPage = (element: ReactElement, options?: { path?: string }) =>
  renderRoutes(
    [
      { path: '/', element },
      { path: '/checkout/:productId/details', element: <p>Paso de pago</p> }
    ],
    options
  );
