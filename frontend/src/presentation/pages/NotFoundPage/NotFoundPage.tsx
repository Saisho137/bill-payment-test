import { Link } from 'react-router';

import { StatusMessage } from '@/shared/ui/molecules/StatusMessage';

export function NotFoundPage() {
  return (
    <StatusMessage
      icon='box'
      title='No encontramos esta página'
      action={<Link to='/'>Volver a la tienda</Link>}
    >
      Puede que el enlace esté roto o que la página ya no exista.
    </StatusMessage>
  );
}
