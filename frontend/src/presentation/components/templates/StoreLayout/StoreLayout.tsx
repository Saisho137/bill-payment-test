import { Outlet } from 'react-router';

import { BrandMark } from '../../molecules/BrandMark';
import { ThemeToggle } from '../../molecules/ThemeToggle';

import styles from './StoreLayout.module.css';

export function StoreLayout() {
  return (
    <div className={styles.layout}>
      <header className={styles.header}>
        <div className={styles.bar}>
          <BrandMark />
          <ThemeToggle />
        </div>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
      <footer className={styles.footer}>
        <p>Tienda demo · Pagos con tarjeta en ambiente de pruebas (sandbox)</p>
      </footer>
    </div>
  );
}
