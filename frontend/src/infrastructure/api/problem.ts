import type { SerializedError } from '@reduxjs/toolkit';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';

import type { Problem } from '@/domain/problem/problem';

const isProblem = (value: unknown): value is Problem =>
  typeof value === 'object' && value !== null && 'code' in value && 'status' in value;

/** Normalizes RTK Query errors: API problems, network failures and the rest */
export function toProblem(error: FetchBaseQueryError | SerializedError | undefined): Problem {
  if (error && 'status' in error) {
    if (isProblem(error.data)) {
      return error.data;
    }
    if (error.status === 'FETCH_ERROR' || error.status === 'TIMEOUT_ERROR') {
      return { status: 0, code: 'NETWORK_ERROR', detail: 'No hay conexión con el servidor' };
    }
    return {
      status: typeof error.status === 'number' ? error.status : 0,
      code: 'UNEXPECTED_ERROR',
      detail: 'Ocurrió un error inesperado'
    };
  }
  return {
    status: 0,
    code: 'UNEXPECTED_ERROR',
    detail: error?.message ?? 'Ocurrió un error inesperado'
  };
}
