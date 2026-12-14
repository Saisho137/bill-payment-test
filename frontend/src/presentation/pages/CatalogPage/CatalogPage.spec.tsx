import { describe, expect, it } from '@jest/globals';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { json, mockApi } from '../../../../test/api-mock';
import { aProduct } from '../../../../test/builders';
import { renderPage } from '../../../../test/render';

import { CatalogPage } from './CatalogPage';

const products = [
  aProduct(),
  aProduct({ id: 'p-2', sku: 'SPK-DRIFT-10', name: 'Parlante portátil Drift', availableUnits: 0 })
];

describe('CatalogPage', () => {
  it('announces loading, then lists the products', async () => {
    mockApi({ 'GET /products': () => json(products) });
    renderPage(<CatalogPage />);

    expect(screen.getByRole('status')).toHaveTextContent('Cargando productos');
    expect(
      await screen.findByRole('article', { name: 'Parlante portátil Drift' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Tecnología que te acompaña' })
    ).toBeInTheDocument();
    expect(screen.queryByText('Cargando productos')).not.toBeInTheDocument();
    // Same live region, now empty: it is never unmounted
    expect(screen.getAllByRole('status')[0]).toBeEmptyDOMElement();
  });

  it('starts the checkout with the chosen product and quantity', async () => {
    mockApi({ 'GET /products': () => json(products) });
    const { store, router } = renderPage(<CatalogPage />);

    await userEvent.click(
      await screen.findByRole('button', { name: /Agregar una unidad de Audífonos/ })
    );
    await userEvent.click(screen.getByRole('button', { name: 'Pagar con tarjeta de crédito' }));

    expect(store.getState().checkout).toMatchObject({ productId: products[0]?.id, quantity: 2 });
    expect(router.state.location.pathname).toBe(`/checkout/${products[0]?.id}/details`);
    expect(await screen.findByText('Paso de pago')).toBeInTheDocument();
  });

  it('shows an empty state when there are no products', async () => {
    mockApi({ 'GET /products': () => json([]) });
    renderPage(<CatalogPage />);

    expect(
      await screen.findByRole('heading', { name: 'Aún no hay productos' })
    ).toBeInTheDocument();
  });

  it('shows an error with a retry that recovers', async () => {
    let attempts = 0;
    mockApi({
      'GET /products': () => {
        attempts += 1;
        return attempts === 1 ? json({ status: 500 }, 500) : json(products);
      }
    });
    renderPage(<CatalogPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('No pudimos cargar los productos');
    await userEvent.click(screen.getByRole('button', { name: 'Intentar de nuevo' }));

    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(2));
  });

  it('explains that the demo is off when CloudFront answers for the stopped API', async () => {
    mockApi({
      'GET /products': () =>
        json(
          { status: 503, code: 'DEMO_OFFLINE', detail: 'La demo está apagada en este momento.' },
          503
        )
    });
    renderPage(<CatalogPage />);

    expect(
      await screen.findByRole('heading', { name: 'La demo está apagada' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
