import { useCallback } from 'react';
import { useNavigate } from 'react-router';

import { checkoutStarted } from '@/application/checkout/checkout.slice';
import { useAppDispatch } from '@/application/hooks';
import type { Product } from '@/domain/catalog/product';
import { useGetProductsQuery } from '@/infrastructure/api/catalog.api';
import { toProblem } from '@/infrastructure/api/problem';
import { Button } from '@/shared/ui/atoms/Button';
import { Icon } from '@/shared/ui/atoms/Icon';
import { VisuallyHidden } from '@/shared/ui/atoms/VisuallyHidden';
import { StatusMessage } from '@/shared/ui/molecules/StatusMessage';

import { ProductGrid, ProductGridSkeleton } from '../../components/organisms/ProductGrid';

import styles from './CatalogPage.module.css';

function CatalogContent() {
  const { data: products, isLoading, isError, error, refetch, isFetching } = useGetProductsQuery();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  const handlePay = useCallback(
    (product: Product, quantity: number) => {
      dispatch(checkoutStarted({ productId: product.id, quantity }));
      void navigate(`/checkout/${product.id}/details`);
    },
    [dispatch, navigate]
  );

  if (isLoading) {
    return <ProductGridSkeleton />;
  }
  // CloudFront answers /api with this problem while the demo's servers are switched off
  if (isError && toProblem(error).code === 'DEMO_OFFLINE') {
    return (
      <StatusMessage icon='clock' title='La demo está apagada'>
        Los servidores se encienden para cada revisión. Vuelve a intentarlo más tarde.
      </StatusMessage>
    );
  }
  if (isError) {
    return (
      <StatusMessage
        tone='error'
        icon='alert'
        title='No pudimos cargar los productos'
        action={
          <Button
            variant='secondary'
            icon={<Icon name='refresh' />}
            loading={isFetching}
            onClick={() => void refetch()}
          >
            Intentar de nuevo
          </Button>
        }
      >
        Revisa tu conexión e inténtalo otra vez.
      </StatusMessage>
    );
  }
  if (!products?.length) {
    return (
      <StatusMessage icon='box' title='Aún no hay productos'>
        Vuelve pronto: estamos preparando el catálogo.
      </StatusMessage>
    );
  }
  return <ProductGrid products={products} onPay={handlePay} />;
}

export function CatalogPage() {
  const { isLoading } = useGetProductsQuery();
  return (
    <section className={styles.page} aria-labelledby='catalog-title'>
      <hgroup className={styles.intro}>
        <h1 id='catalog-title' className={styles.title}>
          Tecnología que te acompaña
        </h1>
        <p className={styles.subtitle}>
          Elige un producto y paga de forma segura con tu tarjeta de crédito Visa o Mastercard.
        </p>
      </hgroup>
      {/* Announced once while the catalog loads; the skeleton itself is hidden from AT. The
          region stays mounted (only its text changes) so screen readers keep tracking it. */}
      <VisuallyHidden>
        <span role='status'>{isLoading ? 'Cargando productos' : ''}</span>
      </VisuallyHidden>
      <CatalogContent />
    </section>
  );
}
