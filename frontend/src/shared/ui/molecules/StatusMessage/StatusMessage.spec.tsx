import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import { StatusMessage } from './StatusMessage';

describe('StatusMessage', () => {
  it('renders a neutral message with its action', () => {
    render(
      <StatusMessage icon='box' title='Vacío' action={<button type='button'>Recargar</button>}>
        Nada por aquí.
      </StatusMessage>
    );

    expect(screen.getByRole('heading', { name: 'Vacío' })).toBeInTheDocument();
    expect(screen.getByText('Nada por aquí.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recargar' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('announces errors immediately', () => {
    render(<StatusMessage tone='error' icon='alert' title='Falló' />);

    expect(screen.getByRole('alert')).toHaveTextContent('Falló');
  });
});
