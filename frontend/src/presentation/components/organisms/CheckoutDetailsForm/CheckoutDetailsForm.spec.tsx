import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { CheckoutDetailsForm, type CheckoutDetailsFormProps } from './CheckoutDetailsForm';

const setup = (props: Partial<CheckoutDetailsFormProps> = {}) => {
  const onSubmit = jest.fn();
  render(
    <CheckoutDetailsForm
      initialCustomer={null}
      initialDelivery={null}
      submitting={false}
      errors={{}}
      formError={null}
      onSubmit={onSubmit}
      {...props}
    />
  );
  return onSubmit;
};

describe('CheckoutDetailsForm', () => {
  it('collects customer, delivery and card data with input masks', async () => {
    const onSubmit = setup();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText('Correo electrónico'), 'ana@example.com');
    await user.type(screen.getByLabelText('Nombre completo'), 'Ana Pérez');
    await user.type(screen.getByLabelText('Celular'), '3001234567');
    await user.selectOptions(screen.getByLabelText('Tipo de documento'), 'CE');
    await user.type(screen.getByLabelText('Número de documento'), 'AB12345');
    await user.type(screen.getByLabelText('Dirección'), 'Calle 10 # 43-12');
    await user.type(screen.getByLabelText('Ciudad'), 'Medellín');
    await user.selectOptions(screen.getByLabelText('Departamento'), 'Antioquia');
    await user.type(screen.getByLabelText('Código postal (opcional)'), '050021');
    await user.type(screen.getByLabelText('Número de la tarjeta'), '5555555555554444');
    await user.type(screen.getByLabelText('Nombre en la tarjeta'), 'ANA PEREZ');
    await user.type(screen.getByLabelText('Vencimiento'), '1229');
    await user.type(screen.getByLabelText('Código de seguridad'), '12a3');
    await user.selectOptions(screen.getByLabelText('Cuotas'), '12');

    expect(screen.getByLabelText('Número de la tarjeta')).toHaveValue('5555 5555 5555 4444');
    expect(screen.getByRole('img', { name: 'Mastercard' })).toBeInTheDocument();
    expect(screen.getByLabelText('Vencimiento')).toHaveValue('12/29');

    await user.click(screen.getByRole('button', { name: 'Continuar al resumen' }));

    expect(onSubmit).toHaveBeenCalledWith({
      customer: {
        email: 'ana@example.com',
        fullName: 'Ana Pérez',
        phone: '3001234567',
        legalIdType: 'CE',
        legalId: 'AB12345'
      },
      delivery: {
        addressLine: 'Calle 10 # 43-12',
        city: 'Medellín',
        region: 'Antioquia',
        postalCode: '050021'
      },
      card: {
        number: '5555 5555 5555 4444',
        holder: 'ANA PEREZ',
        expiry: '12/29',
        cvc: '123',
        installments: 12
      }
    });
  });

  it('prefills saved data but never the card number or CVC', () => {
    setup({
      initialCustomer: {
        email: 'ana@example.com',
        fullName: 'Ana',
        phone: '300',
        legalIdType: 'CC',
        legalId: '1'
      },
      initialDelivery: {
        addressLine: 'Calle 1',
        city: 'Cali',
        region: 'Valle del Cauca',
        postalCode: ''
      },
      initialHolder: 'ANA',
      initialInstallments: 3
    });

    expect(screen.getByLabelText('Correo electrónico')).toHaveValue('ana@example.com');
    expect(screen.getByLabelText('Nombre en la tarjeta')).toHaveValue('ANA');
    expect(screen.getByLabelText('Cuotas')).toHaveValue('3');
    expect(screen.getByLabelText('Número de la tarjeta')).toHaveValue('');
    expect(screen.getByLabelText('Código de seguridad')).toHaveValue('');
  });

  it('shows field errors, the form error and the busy state', () => {
    setup({
      errors: { email: 'Correo inválido', cardNumber: 'Tarjeta no aceptada' },
      formError: 'Revisa los campos',
      submitting: true
    });

    expect(screen.getByLabelText('Correo electrónico')).toHaveAccessibleDescription(
      'Correo inválido'
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Revisa los campos');
    expect(screen.getByRole('button', { name: /Continuar al resumen/ })).toBeDisabled();
  });

  it('hides a field error once that field is edited, until the next submit', async () => {
    const onSubmit = jest.fn();
    const user = userEvent.setup();
    const props = {
      initialCustomer: null,
      initialDelivery: null,
      submitting: false,
      formError: 'Revisa los campos marcados.',
      onSubmit
    };
    const { rerender } = render(
      <CheckoutDetailsForm
        {...props}
        errors={{ cardNumber: 'Revisa el número', email: 'Escribe un correo válido' }}
      />
    );

    await user.type(screen.getByLabelText('Número de la tarjeta'), '4242424242424242');

    expect(screen.queryByText('Revisa el número')).not.toBeInTheDocument();
    expect(screen.getByText('Escribe un correo válido')).toBeInTheDocument();

    // A new submit result shows its errors again, even for fields edited before
    rerender(<CheckoutDetailsForm {...props} errors={{ cardNumber: 'Revisa el número' }} />);
    expect(screen.getByText('Revisa el número')).toBeInTheDocument();
  });

  it('moves focus to the first invalid field after a failed submit', async () => {
    const onSubmit = jest.fn();
    const props = {
      initialCustomer: null,
      initialDelivery: null,
      submitting: false,
      formError: null,
      onSubmit
    };
    const { rerender } = render(<CheckoutDetailsForm {...props} errors={{}} />);
    const submit = screen.getByRole('button', { name: 'Continuar al resumen' });
    await userEvent.click(submit);
    expect(submit).toHaveFocus();

    rerender(
      <CheckoutDetailsForm
        {...props}
        errors={{ cardCvc: 'Revisa el código', city: 'Escribe la ciudad' }}
      />
    );

    expect(screen.getByLabelText('Ciudad')).toHaveFocus();
  });
});
