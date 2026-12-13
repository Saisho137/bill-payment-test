import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { aProduct } from '../../../../../test/builders';

import { ProductCard } from './ProductCard';

describe('ProductCard', () => {
  it('shows the product, its price and the units available', () => {
    render(<ProductCard product={aProduct()} onPay={jest.fn()} />);

    expect(
      screen.getByRole('article', { name: 'Audífonos inalámbricos Aura' })
    ).toBeInTheDocument();
    expect(screen.getByText(/349\.900/)).toBeInTheDocument();
    expect(screen.getByText('12 disponibles')).toHaveAttribute('data-tone', 'success');
    expect(
      screen.getByRole('img', { name: 'Ilustración de Audífonos inalámbricos Aura' })
    ).toHaveAttribute('src', '/images/products/aud-aura-01.svg');
  });

  it('loads the first image eagerly with high priority and the rest lazily', () => {
    const { rerender } = render(<ProductCard product={aProduct()} priority onPay={jest.fn()} />);
    expect(screen.getByRole('img')).toHaveAttribute('fetchpriority', 'high');
    expect(screen.getByRole('img')).not.toHaveAttribute('loading');

    rerender(<ProductCard product={aProduct()} onPay={jest.fn()} />);
    expect(screen.getByRole('img')).toHaveAttribute('loading', 'lazy');
  });

  it('pays the chosen quantity, capped at the order maximum', async () => {
    const onPay = jest.fn();
    const product = aProduct();
    render(<ProductCard product={product} onPay={onPay} />);

    const more = screen.getByRole('button', { name: /Agregar una unidad/ });
    for (let click = 0; click < 6; click += 1) {
      if (!(more as HTMLButtonElement).disabled) {
        await userEvent.click(more);
      }
    }
    await userEvent.click(screen.getByRole('button', { name: 'Pagar con tarjeta de crédito' }));

    expect(more).toBeDisabled();
    expect(onPay).toHaveBeenCalledWith(product, 5);
  });

  it('warns when few units are left', () => {
    render(<ProductCard product={aProduct({ availableUnits: 1 })} onPay={jest.fn()} />);

    expect(screen.getByText('1 disponible')).toHaveAttribute('data-tone', 'warning');
  });

  it('cannot be bought when sold out', () => {
    render(<ProductCard product={aProduct({ availableUnits: 0 })} onPay={jest.fn()} />);

    expect(screen.getByText('Agotado')).toHaveAttribute('data-tone', 'danger');
    expect(screen.queryByRole('group', { name: 'Cantidad' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sin unidades disponibles' })).toBeDisabled();
  });

  it('never offers more units than are left after a stock update', async () => {
    const onPay = jest.fn();
    const { rerender } = render(<ProductCard product={aProduct()} onPay={onPay} />);
    await userEvent.click(screen.getByRole('button', { name: /Agregar una unidad/ }));
    await userEvent.click(screen.getByRole('button', { name: /Agregar una unidad/ }));

    rerender(<ProductCard product={aProduct({ availableUnits: 2 })} onPay={onPay} />);
    await userEvent.click(screen.getByRole('button', { name: 'Pagar con tarjeta de crédito' }));

    expect(onPay).toHaveBeenCalledWith(expect.anything(), 2);
  });
});
