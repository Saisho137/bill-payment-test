import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import { aTransaction } from '../../../../../test/checkout.fixtures';

import { TransactionResult } from './TransactionResult';

describe('TransactionResult', () => {
  it('shows an approved payment with its number and delivery', () => {
    render(
      <TransactionResult
        transaction={aTransaction({
          status: 'APPROVED',
          delivery: { ...aTransaction().delivery, status: 'ASSIGNED' }
        })}
        productName='Audífonos Aura'
        actions={<button type='button'>Volver</button>}
      />
    );

    expect(
      screen.getByRole('heading', { name: '¡Listo! Tu pago fue aprobado' })
    ).toBeInTheDocument();
    expect(screen.getByText('#000042')).toBeInTheDocument();
    expect(screen.getByText('Ana P. · Medellín, Antioquia')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Volver' })).toBeInTheDocument();
    expect(screen.getByRole('article')).toHaveAccessibleName('¡Listo! Tu pago fue aprobado');
  });

  it('labels each result by its own title', () => {
    render(
      <>
        <TransactionResult transaction={aTransaction()} productName='X' />
        <TransactionResult transaction={aTransaction({ status: 'DECLINED' })} productName='Y' />
      </>
    );

    const ids = screen
      .getAllByRole('article')
      .map((article) => article.getAttribute('aria-labelledby'));
    expect(new Set(ids).size).toBe(2);
    expect(screen.getByRole('article', { name: 'Estamos procesando tu pago' })).toBeInTheDocument();
    expect(screen.getByRole('article', { name: 'Tu pago no fue aprobado' })).toBeInTheDocument();
  });

  it('shows the reason of a decline and hides the delivery', () => {
    render(
      <TransactionResult
        transaction={aTransaction({ status: 'DECLINED', statusReason: 'Fondos insuficientes' })}
        productName={undefined}
      />
    );

    expect(screen.getByText('Motivo: Fondos insuficientes')).toBeInTheDocument();
    expect(screen.getByText(/Producto × 1/)).toBeInTheDocument();
    expect(screen.queryByText('Entrega')).not.toBeInTheDocument();
  });

  it('explains a slow pending payment', () => {
    const { rerender } = render(<TransactionResult transaction={aTransaction()} productName='X' />);
    expect(screen.getByText(/No cierres esta página/)).toBeInTheDocument();

    rerender(<TransactionResult transaction={aTransaction()} productName='X' slow />);
    expect(screen.getByText(/Está tardando más de lo normal/)).toBeInTheDocument();
  });
});
