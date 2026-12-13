export const TRANSACTION_STATUSES = ['PENDING', 'APPROVED', 'DECLINED', 'VOIDED', 'ERROR'] as const;
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];
export type FinalStatus = Exclude<TransactionStatus, 'PENDING'>;

/** Who moved the transaction: the API on creation, a client poll, or the background job */
export type StatusChangeSource = 'API' | 'SYNC' | 'RECONCILER';

/** State machine: PENDING is the only non-terminal state */
const TRANSITIONS: Record<TransactionStatus, readonly TransactionStatus[]> = {
  PENDING: ['APPROVED', 'DECLINED', 'VOIDED', 'ERROR'],
  APPROVED: [],
  DECLINED: [],
  VOIDED: [],
  ERROR: []
};

export const canTransition = (from: TransactionStatus, to: TransactionStatus): boolean =>
  TRANSITIONS[from].includes(to);

export const isFinalStatus = (status: TransactionStatus): status is FinalStatus =>
  status !== 'PENDING';

/** Only an approved payment keeps the units; every other outcome gives them back */
export const keepsStock = (status: FinalStatus): boolean => status === 'APPROVED';
