import { describe, expect, it } from '@jest/globals';

import { integritySignature } from './integrity-signature';

describe('integritySignature', () => {
  it('matches the test vector published in the gateway documentation', () => {
    expect(
      integritySignature(
        'sk8-438k4-xmxm392-sn2m',
        2_490_000,
        'COP',
        'prod_integrity_Z5mMke9x0k8gpErbDqwrJXMqsI6SFli6'
      )
    ).toBe('37c8407747e595535433ef8f6a811d853cd943046624a0ec04662b17bbf33bf5');
  });
});
