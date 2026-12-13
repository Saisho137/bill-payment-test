import { useCallback, useState, useSyncExternalStore } from 'react';

import { renderedScheme, subscribeToScheme, toggleScheme, type ColorScheme } from './color-scheme';

/** Rendered scheme plus a toggle; re-renders on system changes and on changes in other tabs */
export function useColorScheme(): { scheme: ColorScheme; toggle: () => void } {
  const [, forceRender] = useState(0);
  const scheme = useSyncExternalStore(subscribeToScheme, renderedScheme);
  const toggle = useCallback(() => {
    toggleScheme();
    forceRender((count) => count + 1);
  }, []);
  return { scheme, toggle };
}
