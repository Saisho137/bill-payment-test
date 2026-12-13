import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

import { env } from '@/infrastructure/config/env';

/**
 * Single RTK Query slice for the backend. Feature endpoints are injected from their own files,
 * so server state lives in the Redux store (one source of truth, visible in Redux DevTools).
 */
export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: fetchBaseQuery({
    baseUrl: env.apiBaseUrl,
    // Sends the anonymous session cookie (same origin through CloudFront / the Vite proxy)
    credentials: 'same-origin'
  }),
  tagTypes: ['Product'],
  endpoints: () => ({})
});
