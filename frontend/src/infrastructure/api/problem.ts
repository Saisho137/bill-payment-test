import type { SerializedError } from '@reduxjs/toolkit';
import type { FetchBaseQueryError } from '@reduxjs/toolkit/query';

/** RFC 9457 body the API answers with on every error */
export interface Problem {
  readonly status: number;
  readonly code: string;
  readonly detail: string;
  readonly [extension: string]: unknown;
}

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
