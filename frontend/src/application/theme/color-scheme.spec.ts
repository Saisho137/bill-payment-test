import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { addColorSchemeMeta, mockSystemScheme } from '../../../test/color-scheme';

import {
  applyScheme,
  COLOR_SCHEME_KEY,
  renderedScheme,
  storedScheme,
  subscribeToScheme,
  THEME_COLORS,
  toggleScheme
} from './color-scheme';

describe('color scheme', () => {
  let meta: HTMLMetaElement;

  beforeEach(() => {
    meta = addColorSchemeMeta();
  });

  it('follows the system preference when nothing is stored', () => {
    mockSystemScheme('dark');

    expect(storedScheme()).toBeNull();
    expect(renderedScheme()).toBe('dark');
  });

  it('ignores unknown stored values', () => {
    mockSystemScheme('light');
    localStorage.setItem(COLOR_SCHEME_KEY, 'sepia');

    expect(renderedScheme()).toBe('light');
  });

  it('pins the opposite of the system scheme when toggled', () => {
    mockSystemScheme('light');

    expect(toggleScheme()).toBe('dark');
    expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBe('dark');
    expect(meta.content).toBe('dark');
  });

  it('makes the browser UI follow a manual scheme, and the system again without one', () => {
    const themeColors = (['light', 'dark'] as const).map((scheme) => {
      const tag = document.createElement('meta');
      tag.name = 'theme-color';
      tag.media = `(prefers-color-scheme: ${scheme})`;
      tag.content = THEME_COLORS[scheme];
      document.head.append(tag);
      return tag;
    });

    applyScheme('dark');
    expect(themeColors.map((tag) => tag.content)).toEqual(['#1b1a19', '#1b1a19']);

    applyScheme(null);
    expect(themeColors.map((tag) => tag.content)).toEqual(['#fafafa', '#1b1a19']);
    themeColors.forEach((tag) => tag.remove());
  });

  it('removes the override when toggling back to the system scheme', () => {
    mockSystemScheme('light');
    toggleScheme();

    expect(toggleScheme()).toBe('light');
    expect(localStorage.getItem(COLOR_SCHEME_KEY)).toBeNull();
    expect(meta.content).toBe('light dark');
  });

  it('keeps a stored override when the system later matches it', () => {
    const system = mockSystemScheme('light');
    toggleScheme();

    system.change('dark');

    expect(storedScheme()).toBe('dark');
  });

  it('does nothing to the document without the meta tag', () => {
    meta.remove();

    expect(() => applyScheme('dark')).not.toThrow();
  });

  it('notifies system changes and overrides made in other tabs, until unsubscribed', () => {
    const system = mockSystemScheme('light');
    const onChange = jest.fn();
    const unsubscribe = subscribeToScheme(onChange);

    system.change('dark');
    localStorage.setItem(COLOR_SCHEME_KEY, 'light');
    window.dispatchEvent(new StorageEvent('storage', { key: COLOR_SCHEME_KEY }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated' }));

    expect(onChange).toHaveBeenCalledTimes(2);
    expect(meta.content).toBe('light');

    unsubscribe();
    expect(system.listenerCount()).toBe(0);
  });
});
