export interface AppEnv {
  /** Same origin by default: CloudFront (and the Vite dev proxy) route /api to the backend */
  readonly apiBaseUrl: string;
}

/** The only module that reads import.meta.env (Jest replaces it with test/env.stub.ts) */
export const env: AppEnv = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '/api/v1'
};
