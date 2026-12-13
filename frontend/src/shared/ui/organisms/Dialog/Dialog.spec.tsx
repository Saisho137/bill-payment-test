import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { Dialog } from './Dialog';

describe('Dialog', () => {
  it('opens as a modal labelled by its title and description', () => {
    render(
      <Dialog title='Paga con tu tarjeta' description='Mouse · 1 unidad' onClose={jest.fn()}>
        <p>Contenido</p>
      </Dialog>
    );

    const dialog = screen.getByRole('dialog', { name: 'Paga con tu tarjeta' });
    expect(dialog).toHaveAttribute('open');
    expect(dialog).toHaveAccessibleDescription('Mouse · 1 unidad');
    expect(dialog).toHaveAttribute('data-variant', 'modal');
  });

  it('closes with the button and with Escape (cancel event)', async () => {
    const onClose = jest.fn();
    render(
      <Dialog title='Resumen' variant='sheet' closeLabel='Cerrar resumen' onClose={onClose}>
        <p>Contenido</p>
      </Dialog>
    );

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar resumen' }));
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));

    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('closes the native dialog when unmounted', () => {
    const { unmount } = render(
      <Dialog title='Resumen' onClose={jest.fn()}>
        <p>Contenido</p>
      </Dialog>
    );
    const dialog = screen.getByRole('dialog');

    unmount();

    expect(dialog).not.toHaveAttribute('open');
  });
});
