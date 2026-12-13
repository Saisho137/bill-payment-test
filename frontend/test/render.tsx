import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';

import { makeStore } from '@/app/store';

/** Renders routes with a real store and an in-memory router (no browser history needed) */
export function renderRoutes(routes: RouteObject[], { path = '/' } = {}) {
  const store = makeStore();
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
