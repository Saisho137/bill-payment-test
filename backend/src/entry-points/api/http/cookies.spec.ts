import { describe, expect, it } from '@jest/globals';

import { readCookie } from './cookies';

describe('readCookie', () => {
  it.each([
    ['sid=abc.123.sig', 'abc.123.sig'],
    ['theme=dark; sid=abc; lang=es', 'abc'],
    ['  sid = spaced ', 'spaced'],
    ['xsid=nope; sidx=nope', undefined],
    ['=orphan; sid', undefined],
    [undefined, undefined]
  ])('reads sid from %p', (header, expected) => {
    expect(readCookie(header, 'sid')).toBe(expected);
  });
});
