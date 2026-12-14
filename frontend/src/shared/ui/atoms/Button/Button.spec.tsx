import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Button } from './Button';

describe('Button', () => {
  it('is a native button of type "button" by default', async () => {
    const onClick = jest.fn();
    render(<Button onClick={onClick}>Pagar</Button>);

    const button = screen.getByRole('button', { name: 'Pagar' });
    await userEvent.click(button);

    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('data-variant', 'primary');
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('exposes variant, size and width for styling', () => {
    render(
      <Button variant='secondary' size='lg' fullWidth type='submit' className='extra'>
        Enviar
      </Button>
    );

    expect(screen.getByRole('button')).toMatchObject({ type: 'submit', className: 'button extra' });
    expect(screen.getByRole('button')).toHaveAttribute('data-full-width', 'true');
    expect(screen.getByRole('button')).toHaveAttribute('data-size', 'lg');
  });

  it('blocks clicks and announces progress while loading', async () => {
    const onClick = jest.fn();
    render(
      <Button loading onClick={onClick}>
        Pagar
      </Button>
    );

    await userEvent.click(screen.getByRole('button', { name: /Pagar/ }));

    expect(screen.getByRole('button', { name: /Pagar/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Pagar/ })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Procesando');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('stays blocked while loading even when explicitly enabled', async () => {
    const onClick = jest.fn();
    render(
      <Button loading disabled={false} onClick={onClick}>
        Pagar
      </Button>
    );

    await userEvent.click(screen.getByRole('button', { name: /Pagar/ }));

    expect(screen.getByRole('button', { name: /Pagar/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Pagar/ })).toHaveAttribute('aria-busy', 'true');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('renders an icon next to the label', () => {
    render(<Button icon={<svg data-testid='icon' />}>Con ícono</Button>);

    expect(screen.getByTestId('icon')).toBeInTheDocument();
  });
});
