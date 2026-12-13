import { useColorScheme } from '@/application/theme/use-color-scheme';
import { Icon } from '@/shared/ui/atoms/Icon';

import styles from './ThemeToggle.module.css';

/** Two-state toggle: shows the rendered scheme, switches to the opposite one */
export function ThemeToggle() {
  const { scheme, toggle } = useColorScheme();
  const target = scheme === 'dark' ? 'claro' : 'oscuro';
  return (
    <button
      type='button'
      className={styles.toggle}
      onClick={toggle}
      aria-label={`Cambiar a tema ${target}`}
      title={`Cambiar a tema ${target}`}
    >
      <Icon name={scheme === 'dark' ? 'moon' : 'sun'} />
    </button>
  );
}
