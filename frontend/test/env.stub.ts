import type { AppEnv } from '@/infrastructure/config/env';

export const env: AppEnv = {
  apiBaseUrl: 'http://localhost/api/v1',
  paymentGatewayUrl: 'https://gateway.test/v1',
  paymentGatewayPublicKey: 'pub_test_key'
};
