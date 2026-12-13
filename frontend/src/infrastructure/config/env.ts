export interface AppEnv {
  /** Same origin by default: CloudFront (and the Vite dev proxy) route /api to the backend */
  readonly apiBaseUrl: string;
  /** Card tokenization happens in the browser, straight against the payment gateway */
  readonly paymentGatewayUrl: string;
  /** Public key: safe in the browser, it can only create tokens */
  readonly paymentGatewayPublicKey: string;
}

/** The only module that reads import.meta.env (Jest replaces it with test/env.stub.ts) */
export const env: AppEnv = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '/api/v1',
  paymentGatewayUrl: (import.meta.env.VITE_PAYMENT_GATEWAY_URL ?? '').replace(/\/$/, ''),
  paymentGatewayPublicKey: import.meta.env.VITE_PAYMENT_GATEWAY_PUBLIC_KEY ?? ''
};
