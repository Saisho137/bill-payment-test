import { describe, expect, it } from '@jest/globals';

import { toProblem } from './problem';

describe('toProblem', () => {
  it('keeps API problems as they are', () => {
    const problem = { status: 409, code: 'OUT_OF_STOCK', detail: 'Sin unidades' };

    expect(toProblem({ status: 409, data: problem })).toBe(problem);
  });

  it('turns network failures into NETWORK_ERROR', () => {
    expect(toProblem({ status: 'FETCH_ERROR', error: 'Failed to fetch' })).toMatchObject({
      code: 'NETWORK_ERROR'
    });
    expect(toProblem({ status: 'TIMEOUT_ERROR', error: 'timeout' })).toMatchObject({
      code: 'NETWORK_ERROR'
    });
  });

  it('wraps anything else as unexpected', () => {
    expect(toProblem({ status: 502, data: '<html>' })).toMatchObject({
      status: 502,
      code: 'UNEXPECTED_ERROR'
    });
    expect(
      toProblem({ status: 'PARSING_ERROR', originalStatus: 200, data: '', error: 'x' })
    ).toMatchObject({ status: 0 });
    expect(toProblem({ message: 'boom' })).toMatchObject({
      code: 'UNEXPECTED_ERROR',
      detail: 'boom'
    });
    expect(toProblem(undefined)).toMatchObject({ detail: 'Ocurrió un error inesperado' });
  });
});
