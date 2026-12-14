/**
 * RFC 9457 body the API answers with on every error. A plain contract shared by the adapters
 * that produce it and the use cases and screens that read it.
 */
export interface Problem {
  readonly status: number;
  readonly code: string;
  readonly detail: string;
  readonly [extension: string]: unknown;
}
