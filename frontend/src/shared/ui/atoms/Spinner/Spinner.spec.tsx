import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import { Spinner } from './Spinner';

describe('Spinner', () => {
  it('announces a default label', () => {
    render(<Spinner />);

    expect(screen.getByRole('status')).toHaveTextContent('Cargando');
  });

  it('accepts a custom label and size', () => {
    render(<Spinner label='Pagando' size='sm' />);

    expect(screen.getByRole('status')).toHaveTextContent('Pagando');
    expect(screen.getByRole('status')).toHaveAttribute('data-size', 'sm');
  });
});
