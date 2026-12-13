import { baseApi } from './base-api';

export interface SessionInfo {
  readonly expiresAt: string;
}

/** Anonymous session cookie used by the API for per-client rate limiting */
export const sessionApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    startSession: build.mutation<SessionInfo, void>({
      query: () => ({ url: '/sessions', method: 'POST' })
    })
  })
});

export const { useStartSessionMutation } = sessionApi;
