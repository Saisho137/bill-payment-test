import type { Product } from '@/domain/catalog/product';

import { ProductCard } from '../ProductCard';

import styles from './ProductGrid.module.css';

export interface ProductGridProps {
  readonly products: readonly Product[];
  readonly onPay: (product: Product, quantity: number) => void;
}

export function ProductGrid({ products, onPay }: ProductGridProps) {
  return (
    <ul className={styles.grid} aria-label='Productos'>
      {products.map((product, index) => (
        <li key={product.id} className={styles.item}>
          <ProductCard product={product} priority={index === 0} onPay={onPay} />
        </li>
      ))}
    </ul>
  );
}

/** Placeholder with the same layout as the cards: no layout shift when products arrive */
export function ProductGridSkeleton({ count = 3 }: { readonly count?: number }) {
  return (
    <ul className={`${styles.grid} ${styles.skeleton}`} aria-hidden='true' inert>
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className={styles.item}>
          <div className={styles.placeholder}>
            <span className={styles.block} />
            <span className={styles.line} />
            <span className={styles.line} data-short />
            <span className={styles.button} />
          </div>
        </li>
      ))}
    </ul>
  );
}
