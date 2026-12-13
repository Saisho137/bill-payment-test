import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react';

import { renderRoutes } from '../../../../../test/render';

import { StoreLayout } from './StoreLayout';

describe('StoreLayout', () => {
  it('frames the page with the brand, theme toggle and footer', () => {
    renderRoutes([
      { element: <StoreLayout />, children: [{ index: true, element: <p>Contenido</p> }] }
    ]);

    expect(screen.getByRole('link', { name: 'Kiosko, ir al inicio' })).toHaveAttribute('href', '/');
    expect(screen.getByRole('button', { name: /Cambiar a tema/ })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveTextContent('Contenido');
    expect(screen.getByRole('contentinfo')).toHaveTextContent(/sandbox/);
  });
});
