import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { acceptanceTokens, aQuote, readyCheckout } from '../../../../../test/checkout.fixtures';

import { PaymentSummary, type PaymentSummaryProps } from './PaymentSummary';

const setup = (props: Partial<PaymentSummaryProps> = {}) => {
  const onPay = jest.fn();
  const onEdit = jest.fn();
  render(
    <PaymentSummary
      productName='Audífonos Aura'
      quote={aQuote()}
      delivery={readyCheckout.delivery}
      card={readyCheckout.card}
      acceptance={acceptanceTokens}
      paying={false}
      error={null}
      onPay={onPay}
      onEdit={onEdit}
      {...props}
    />
  );
  return { onPay, onEdit };
};

describe('PaymentSummary', () => {
  it('shows product amount, base fee, delivery fee and total', () => {
    setup();

    expect(screen.getByText('Tarifa base').nextSibling).toHaveTextContent('3.500');
    expect(screen.getByText('Envío').nextSibling).toHaveTextContent('9.000');
    expect(screen.getByText('Total a pagar').nextSibling).toHaveTextContent('362.400');
    expect(screen.getByText(/Terminada en 4242 · 2 cuotas/)).toBeInTheDocument();
  });

  it('pays only after both consents are accepted, sending their tokens', async () => {
    const { onPay } = setup();
    const pay = screen.getByRole('button', { name: /Pagar/ });

    expect(pay).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /términos y condiciones/ }));
    expect(pay).toBeDisabled();
    await userEvent.click(screen.getByRole('checkbox', { name: /datos personales/ }));
    await userEvent.click(pay);

    expect(onPay).toHaveBeenCalledWith({ acceptanceToken: 'acc-1', personalAuthToken: 'per-1' });
    expect(screen.getByRole('link', { name: 'términos y condiciones' })).toHaveAttribute(
      'href',
      acceptanceTokens.acceptancePermalink
    );
  });

  it('cannot pay while the consent documents are loading', async () => {
    setup({ acceptance: undefined, card: { ...readyCheckout.card, installments: 1 } });
    await userEvent.click(screen.getByRole('checkbox', { name: /términos/ }));
    await userEvent.click(screen.getByRole('checkbox', { name: /datos personales/ }));

    expect(screen.getByRole('button', { name: /Pagar/ })).toBeDisabled();
    expect(screen.getByText(/1 cuota$/)).toBeInTheDocument();
  });

  it('lets the customer go back to edit and shows payment errors', async () => {
    const { onEdit } = setup({ error: 'Hiciste demasiados intentos' });

    await userEvent.click(screen.getByRole('button', { name: 'Editar datos o tarjeta' }));

    expect(onEdit).toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('Hiciste demasiados intentos');
  });

  it('blocks paying again and editing while the payment is in progress', async () => {
    const { onPay, onEdit } = setup({ paying: true });

    await userEvent.click(screen.getByRole('button', { name: /Pagar/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Editar datos o tarjeta' }));

    expect(screen.getByRole('button', { name: /Pagar/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Editar datos o tarjeta' })).toBeDisabled();
    expect(onPay).not.toHaveBeenCalled();
    expect(onEdit).not.toHaveBeenCalled();
  });
});
