import { readItem, writeItem } from '@/infrastructure/storage/safe-storage';

export type ColorScheme = 'light' | 'dark';

export const COLOR_SCHEME_KEY = 'color-scheme';
const DARK_QUERY = '(prefers-color-scheme: dark)';

export const isColorScheme = (value: unknown): value is ColorScheme =>
  value === 'light' || value === 'dark';

export const systemScheme = (): ColorScheme =>
  window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light';

export function storedScheme(): ColorScheme | null {
  const value = readItem(localStorage, COLOR_SCHEME_KEY);
  return isColorScheme(value) ? value : null;
}

/** What the user sees: the stored override, or the system preference */
export const renderedScheme = (): ColorScheme => storedScheme() ?? systemScheme();

/**
 * Browser UI color per scheme: --color-bg (--palette-paper / --palette-ink-900). Duplicated
 * here and in public/theme-init.js because both run before or without the stylesheet.
 */
export const THEME_COLORS: Record<ColorScheme, string> = { light: '#fafafa', dark: '#1b1a19' };

/**
 * The meta tag drives the CSS `color-scheme` (see tokens.css). The theme-color tags carry a
 * media query per system scheme, so a manual override has to rewrite both or the browser UI
 * would keep following the system.
 */
export function applyScheme(override: ColorScheme | null): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = override ?? 'light dark';
  }
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((themeColor) => {
    const own: ColorScheme = themeColor.media.includes('dark') ? 'dark' : 'light';
    themeColor.content = THEME_COLORS[override ?? own];
  });
}

/**
 * Two-state toggle: switch to the opposite of what is rendered. Picking the scheme the system
 * already uses removes the override (so the site follows the OS again) instead of pinning it.
 */
export function toggleScheme(): ColorScheme {
  const target: ColorScheme = renderedScheme() === 'dark' ? 'light' : 'dark';
  const override = target === systemScheme() ? null : target;
  writeItem(localStorage, COLOR_SCHEME_KEY, override);
  applyScheme(override);
  return target;
}

/** Keeps every open tab and the system preference in sync */
export function subscribeToScheme(onChange: () => void): () => void {
  const media = window.matchMedia(DARK_QUERY);
  const onStorage = (event: StorageEvent) => {
    if (event.key === COLOR_SCHEME_KEY) {
      applyScheme(storedScheme());
      onChange();
    }
  };
  media.addEventListener('change', onChange);
  window.addEventListener('storage', onStorage);
  return () => {
    media.removeEventListener('change', onChange);
    window.removeEventListener('storage', onStorage);
  };
}
