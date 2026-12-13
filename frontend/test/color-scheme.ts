import { jest } from '@jest/globals';

type Listener = () => void;

/** Simulates the OS preference and lets tests flip it at runtime */
export function mockSystemScheme(initial: 'light' | 'dark') {
  let dark = initial === 'dark';
  const listeners = new Set<Listener>();
  jest.mocked(window.matchMedia).mockImplementation(
    (query: string) =>
      ({
        get matches() {
          return query.includes('dark') ? dark : !dark;
        },
        media: query,
        addEventListener: (_type: string, listener: Listener) => listeners.add(listener),
        removeEventListener: (_type: string, listener: Listener) => listeners.delete(listener)
      }) as unknown as MediaQueryList
  );
  return {
    change(next: 'light' | 'dark') {
      dark = next === 'dark';
      listeners.forEach((listener) => listener());
    },
    listenerCount: () => listeners.size
  };
}

export function addColorSchemeMeta(): HTMLMetaElement {
  document.head.querySelector('meta[name="color-scheme"]')?.remove();
  const meta = document.createElement('meta');
  meta.name = 'color-scheme';
  meta.content = 'light dark';
  document.head.append(meta);
  return meta;
}
