import type { CardBrand } from '@/domain/card/card-number';

import styles from './CardBrandLogo.module.css';

const NAMES: Record<CardBrand, string> = { VISA: 'Visa', MASTERCARD: 'Mastercard' };

/** Simplified brand marks, drawn inline (no image request) */
export function CardBrandLogo({ brand }: { readonly brand: CardBrand }) {
  return (
    <span className={styles.logo} data-brand={brand} role='img' aria-label={NAMES[brand]}>
      {brand === 'VISA' ? (
        <svg viewBox='0 0 48 16' width='40' height='14' aria-hidden='true' focusable='false'>
          <text x='0' y='14' className={styles.visa}>
            VISA
          </text>
        </svg>
      ) : (
        <svg viewBox='0 0 36 22' width='32' height='20' aria-hidden='true' focusable='false'>
          <circle cx='12' cy='11' r='10' fill='#eb001b' />
          <circle cx='24' cy='11' r='10' fill='#f79e1b' />
          <path d='M18 3a10 10 0 0 1 0 16 10 10 0 0 1 0-16Z' fill='#ff5f00' />
        </svg>
      )}
    </span>
  );
}
