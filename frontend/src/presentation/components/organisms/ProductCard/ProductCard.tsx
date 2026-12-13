import { useState } from 'react';

import {
  clampQuantity,
  isLowStock,
  isSoldOut,
  maxPurchasableUnits,
  type Product
} from '@/domain/catalog/product';
import { formatMoney } from '@/domain/money/money';
import { Badge } from '@/shared/ui/atoms/Badge';
import { Button } from '@/shared/ui/atoms/Button';
import { Icon } from '@/shared/ui/atoms/Icon';
import { QuantityStepper } from '@/shared/ui/molecules/QuantityStepper';

import styles from './ProductCard.module.css';

export interface ProductCardProps {
  readonly product: Product;
  /** The likely LCP image loads first; the rest wait until they approach the viewport */
  readonly priority?: boolean;
  readonly onPay: (product: Product, quantity: number) => void;
}

function StockBadge({ product }: { readonly product: Product }) {
  if (isSoldOut(product)) {
    return <Badge tone='danger'>Agotado</Badge>;
  }
  const units = `${product.availableUnits} ${product.availableUnits === 1 ? 'disponible' : 'disponibles'}`;
  return <Badge tone={isLowStock(product) ? 'warning' : 'success'}>{units}</Badge>;
}

export function ProductCard({ product, priority = false, onPay }: ProductCardProps) {
  const [quantity, setQuantity] = useState(() => clampQuantity(1, product));
  const soldOut = isSoldOut(product);
  // Stock can drop after a refetch: never offer more than what is left
  const safeQuantity = clampQuantity(quantity, product);

  return (
    <article className={styles.card} aria-labelledby={`product-${product.id}`}>
      <img
        className={styles.media}
        src={`${product.imagePath}.svg`}
        alt={`Ilustración de ${product.name}`}
        width={400}
        height={300}
        decoding='async'
        {...(priority ? { fetchPriority: 'high' } : { loading: 'lazy' })}
      />
      <header className={styles.header}>
        <h2 id={`product-${product.id}`} className={styles.title}>
          {product.name}
        </h2>
        <StockBadge product={product} />
      </header>
      <p className={styles.description}>{product.description}</p>
      <footer className={styles.footer}>
        <p className={styles.price}>
          <span className={styles.priceLabel}>Precio</span>
          <data value={product.priceInCents / 100}>
            {formatMoney(product.priceInCents, product.currency)}
          </data>
        </p>
        {soldOut ? null : (
          <QuantityStepper
            value={safeQuantity}
            max={maxPurchasableUnits(product)}
            onChange={setQuantity}
            itemName={product.name}
          />
        )}
        <Button
          fullWidth
          size='lg'
          icon={<Icon name='card' />}
          disabled={soldOut}
          onClick={() => onPay(product, safeQuantity)}
        >
          {soldOut ? 'Sin unidades disponibles' : 'Pagar con tarjeta de crédito'}
        </Button>
      </footer>
    </article>
  );
}
