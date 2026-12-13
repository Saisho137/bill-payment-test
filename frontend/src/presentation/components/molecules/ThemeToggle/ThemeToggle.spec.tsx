import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { addColorSchemeMeta, mockSystemScheme } from '../../../../../test/color-scheme';

import { ThemeToggle } from './ThemeToggle';

describe('ThemeToggle', () => {
  it('offers the opposite scheme and switches to it', async () => {
    const meta = addColorSchemeMeta();
    mockSystemScheme('light');
    render(<ThemeToggle />);

    await userEvent.click(screen.getByRole('button', { name: 'Cambiar a tema oscuro' }));

    expect(meta.content).toBe('dark');
    expect(screen.getByRole('button', { name: 'Cambiar a tema claro' })).toBeInTheDocument();
  });
});
