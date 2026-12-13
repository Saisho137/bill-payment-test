import { describe, expect, it } from '@jest/globals';
import { render, screen, waitFor } from '@testing-library/react';

import { json, mockApi } from '../../test/api-mock';
import { aProduct } from '../../test/builders';

import { App } from './App';
import { makeStore } from './store';

describe('App', () => {
  it('starts an anonymous session and renders the catalog', async () => {
    const fetchMock = mockApi({
      'POST /sessions': () => json({ expiresAt: '2026-12-13T12:00:00.000Z' }, 201),
      'GET /products': () => json([aProduct()])
    });
    render(<App store={makeStore()} />);

    expect(
      await screen.findByRole('article', { name: 'Audífonos inalámbricos Aura' })
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(fetchMock.mock.calls.map(([request]) => (request as Request).method)).toContain('POST')
    );
  });

  it('keeps working when the session cannot start (the API falls back to the IP)', async () => {
    mockApi({
      'POST /sessions': () => json({ status: 429 }, 429),
      'GET /products': () => json([aProduct()])
    });
    render(<App />);

    expect(await screen.findByRole('article')).toBeInTheDocument();
  });
});
