import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { QuantityStepper } from './QuantityStepper';

const setup = (props: Partial<Parameters<typeof QuantityStepper>[0]> = {}) => {
  const onChange = jest.fn();
  render(<QuantityStepper value={2} max={3} onChange={onChange} itemName='Mouse' {...props} />);
  return {
    onChange,
    less: screen.getByRole('button', { name: 'Quitar una unidad de Mouse' }),
    more: screen.getByRole('button', { name: 'Agregar una unidad de Mouse' })
  };
};

describe('QuantityStepper', () => {
  it('is a labelled group that announces the current value', () => {
    setup();

    expect(screen.getByRole('group', { name: 'Cantidad' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2');
  });

  it('steps down and up', async () => {
    const { onChange, less, more } = setup();

    await userEvent.click(less);
    await userEvent.click(more);

    expect(onChange.mock.calls).toEqual([[1], [3]]);
  });

  it('disables the buttons at the limits', () => {
    const { less, more } = setup({ value: 1, max: 1 });

    expect(less).toBeDisabled();
    expect(more).toBeDisabled();
  });

  it('can be disabled entirely and relabelled', () => {
    const { less, more } = setup({ disabled: true, label: 'Unidades' });

    expect(screen.getByRole('group', { name: 'Unidades' })).toBeInTheDocument();
    expect(less).toBeDisabled();
    expect(more).toBeDisabled();
  });
});
