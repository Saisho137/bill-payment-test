import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import { Badge } from './Badge';

describe('Badge', () => {
  it('renders its text with a neutral tone by default', () => {
    render(<Badge>Nuevo</Badge>);

    expect(screen.getByText('Nuevo')).toHaveAttribute('data-tone', 'neutral');
  });

  it('accepts a tone', () => {
    render(<Badge tone='danger'>Agotado</Badge>);

    expect(screen.getByText('Agotado')).toHaveAttribute('data-tone', 'danger');
  });
});
