import { describe, expect, it } from '@jest/globals';

import { paymentProblemMessage, STATUS_COPY } from './messages';

const problem = (code: string, extra = {}) => ({ status: 409, code, detail: 'x', ...extra });

describe('paymentProblemMessage', () => {
  it.each([
    [problem('TOO_MANY_PAYMENT_ATTEMPTS', { retryAfterSeconds: 900 }), 'en 15 minutos'],
    [problem('TOO_MANY_REQUESTS', { retryAfterSeconds: 30 }), 'en 1 minuto.'],
    [problem('TOO_MANY_REQUESTS'), 'Espera unos minutos'],
    [problem('QUOTE_CHANGED'), 'El total cambió'],
    [problem('OUT_OF_STOCK'), 'Ya no quedan unidades'],
    [problem('NETWORK_ERROR'), 'no se te cobrará dos veces'],
    [problem('PAYMENT_GATEWAY_UNAVAILABLE'), 'no está disponible'],
    [problem('REQUEST_IN_PROGRESS'), 'se está procesando'],
    [problem('WHATEVER'), 'No pudimos procesar el pago']
  ])('explains %j', (input, expected) => {
    expect(paymentProblemMessage(input)).toContain(expected);
  });

  it('has copy for every status', () => {
    expect(Object.keys(STATUS_COPY).sort()).toEqual([
      'APPROVED',
      'DECLINED',
      'ERROR',
      'PENDING',
      'VOIDED'
    ]);
  });
});
