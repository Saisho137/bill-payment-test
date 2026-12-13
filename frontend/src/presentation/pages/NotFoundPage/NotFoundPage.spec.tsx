import { describe, expect, it } from '@jest/globals';
import { screen } from '@testing-library/react';

import { renderPage } from '../../../../test/render';

import { NotFoundPage } from './NotFoundPage';

describe('NotFoundPage', () => {
  it('explains the problem and links back to the store', () => {
    renderPage(<NotFoundPage />);

    expect(screen.getByRole('heading', { name: 'No encontramos esta página' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Volver a la tienda' })).toHaveAttribute('href', '/');
  });
});
