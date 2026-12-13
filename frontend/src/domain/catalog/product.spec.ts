import { describe, expect, it } from '@jest/globals';

import {
  clampQuantity,
  isLowStock,
  isSoldOut,
  MAX_UNITS_PER_ORDER,
  maxPurchasableUnits
} from './product';

describe('product rules', () => {
  it.each([
    [0, true],
    [-1, true],
    [1, false]
  ])('isSoldOut with %i units is %p', (availableUnits, expected) => {
    expect(isSoldOut({ availableUnits })).toBe(expected);
  });

  it.each([
    [0, false],
    [1, true],
    [3, true],
    [4, false]
  ])('isLowStock with %i units is %p', (availableUnits, expected) => {
    expect(isLowStock({ availableUnits })).toBe(expected);
  });

  it.each([
    [0, 0],
    [2, 2],
    [12, MAX_UNITS_PER_ORDER],
    [-3, 0]
  ])('maxPurchasableUnits with %i available is %i', (availableUnits, expected) => {
    expect(maxPurchasableUnits({ availableUnits })).toBe(expected);
  });

  it.each([
    [3, 12, 3],
    [9, 12, 5],
    [4, 2, 2],
    [0, 12, 1],
    [-2, 12, 1],
    [2.7, 12, 2],
    [Number.NaN, 12, 1],
    [1, 0, 0]
  ])('clampQuantity(%p) with %i available is %i', (quantity, availableUnits, expected) => {
    expect(clampQuantity(quantity, { availableUnits })).toBe(expected);
  });
});
