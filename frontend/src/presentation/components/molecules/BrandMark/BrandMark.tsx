import { Link } from 'react-router';

import styles from './BrandMark.module.css';

export function BrandMark() {
  return (
    <Link to='/' className={styles.brand} aria-label='Kiosko, ir al inicio'>
      <svg viewBox='0 0 32 32' width='32' height='32' aria-hidden='true' focusable='false'>
        <rect width='32' height='32' rx='9' className={styles.outer} />
        <rect x='8' y='8' width='16' height='16' rx='5' className={styles.middle} />
        <rect x='13' y='13' width='6' height='6' rx='2' className={styles.outer} />
      </svg>
      <span className={styles.name}>Kiosko</span>
    </Link>
  );
}
