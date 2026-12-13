import { describe, expect, it } from '@jest/globals';
import { act, renderHook } from '@testing-library/react';

import { addColorSchemeMeta, mockSystemScheme } from '../../../test/color-scheme';

import { useColorScheme } from './use-color-scheme';

describe('useColorScheme', () => {
  it('exposes the rendered scheme and re-renders when toggled', () => {
    addColorSchemeMeta();
    mockSystemScheme('light');
    const { result } = renderHook(() => useColorScheme());

    expect(result.current.scheme).toBe('light');
    act(() => result.current.toggle());
    expect(result.current.scheme).toBe('dark');
  });

  it('follows system changes while no override is stored', () => {
    addColorSchemeMeta();
    const system = mockSystemScheme('light');
    const { result } = renderHook(() => useColorScheme());

    act(() => system.change('dark'));

    expect(result.current.scheme).toBe('dark');
  });
});
