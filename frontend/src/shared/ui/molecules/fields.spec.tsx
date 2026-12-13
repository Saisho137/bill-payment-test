import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Alert } from './Alert';
import { CheckboxField } from './CheckboxField';
import { SelectField } from './SelectField';
import { TextField } from './TextField';

describe('TextField', () => {
  it('links label, hint and error to the input', () => {
    render(
      <TextField
        label='Correo'
        hint='Te enviamos el recibo'
        error='Correo inválido'
        adornment={<span>@</span>}
      />
    );

    const input = screen.getByRole('textbox', { name: 'Correo' });
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAccessibleDescription('Te enviamos el recibo Correo inválido');
    expect(screen.getByText('@')).toBeInTheDocument();
  });

  it('has no description without hint or error', () => {
    render(<TextField label='Ciudad' className='extra' />);

    expect(screen.getByRole('textbox', { name: 'Ciudad' })).not.toHaveAttribute('aria-describedby');
  });
});

describe('SelectField', () => {
  it('renders a native select with placeholder and error', async () => {
    const onChange = jest.fn();
    render(
      <SelectField
        label='Departamento'
        placeholder='Elige uno'
        options={[{ value: 'Antioquia', label: 'Antioquia' }]}
        value=''
        onChange={onChange}
        error='Elige el departamento'
      />
    );

    const select = screen.getByRole('combobox', { name: 'Departamento' });
    expect(select).toHaveAccessibleDescription('Elige el departamento');
    await userEvent.selectOptions(select, 'Antioquia');
    expect(onChange).toHaveBeenCalled();
  });

  it('works without placeholder or error', () => {
    render(
      <SelectField label='Tipo' options={[{ value: 'CC', label: 'Cédula' }]} className='extra' />
    );

    expect(screen.getByRole('combobox', { name: 'Tipo' })).not.toHaveAttribute('aria-invalid');
  });
});

describe('CheckboxField', () => {
  it('toggles from its label', async () => {
    render(<CheckboxField className='extra'>Acepto</CheckboxField>);

    await userEvent.click(screen.getByText('Acepto'));

    expect(screen.getByRole('checkbox', { name: 'Acepto' })).toBeChecked();
  });
});

describe('Alert', () => {
  it('announces errors as alerts and the rest as status', () => {
    const { rerender } = render(<Alert tone='error'>Falló</Alert>);
    expect(screen.getByRole('alert')).toHaveTextContent('Falló');

    rerender(<Alert tone='success'>Listo</Alert>);
    expect(screen.getByRole('status')).toHaveTextContent('Listo');

    rerender(<Alert>Info</Alert>);
    expect(screen.getByRole('status')).toHaveAttribute('data-tone', 'info');
  });
});
