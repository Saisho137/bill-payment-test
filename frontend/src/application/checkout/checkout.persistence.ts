import { readItem, writeItem } from '@/infrastructure/storage/safe-storage';

import { type CheckoutState, initialCheckoutState } from './checkout.slice';

export const PROGRESS_KEY = 'checkout:progress:v1';
export const SENSITIVE_KEY = 'checkout:details:v1';

/** Progress survives closing the tab for a while; personal data only lives in this tab */
export const PROGRESS_TTL_MS = 30 * 60_000;
export const SENSITIVE_TTL_MS = 15 * 60_000;

type Progress = Pick<
  CheckoutState,
  'productId' | 'quantity' | 'idempotencyKey' | 'transactionId' | 'submission'
>;
type Sensitive = Pick<CheckoutState, 'customer' | 'customerId' | 'delivery' | 'card'>;

interface Envelope<T> {
  readonly savedAt: number;
  readonly data: T;
}

function read<T>(storage: Storage, key: string, ttlMs: number, now: number): T | null {
  const raw = readItem(storage, key);
  if (!raw) {
    return null;
  }
  try {
    const envelope = JSON.parse(raw) as Envelope<T>;
    if (typeof envelope.savedAt !== 'number' || now - envelope.savedAt > ttlMs || !envelope.data) {
      writeItem(storage, key, null);
      return null;
    }
    return envelope.data;
  } catch {
    writeItem(storage, key, null);
    return null;
  }
}

const write = (storage: Storage, key: string, data: unknown, now: number) =>
  writeItem(storage, key, JSON.stringify({ savedAt: now, data }));

/**
 * Splits the checkout between storages:
 * - localStorage: step progress and the idempotency key. Other tabs read it when paying (see
 *   payCheckout) and join an unfinished attempt instead of starting a second one
 * - sessionStorage: personal data and the card token, gone when the tab closes
 * Card number and CVC are never stored anywhere. A finished checkout clears both.
 */
export function saveCheckout(state: CheckoutState, now = Date.now()): void {
  if (state.productId === null) {
    writeItem(localStorage, PROGRESS_KEY, null);
    writeItem(sessionStorage, SENSITIVE_KEY, null);
    return;
  }
  const { productId, quantity, idempotencyKey, transactionId, submission } = state;
  write(
    localStorage,
    PROGRESS_KEY,
    { productId, quantity, idempotencyKey, transactionId, submission },
    now
  );
  const { customer, customerId, delivery, card } = state;
  write(sessionStorage, SENSITIVE_KEY, { customer, customerId, delivery, card }, now);
}

export function loadCheckout(now = Date.now()): CheckoutState | undefined {
  const progress = read<Progress>(localStorage, PROGRESS_KEY, PROGRESS_TTL_MS, now);
  if (!progress || typeof progress.productId !== 'string') {
    return undefined;
  }
  const sensitive = read<Sensitive>(sessionStorage, SENSITIVE_KEY, SENSITIVE_TTL_MS, now);
  return { ...initialCheckoutState, ...progress, ...(sensitive ?? {}) };
}
