/** Key-value cache with expiry. In-memory today; a Redis adapter would implement the same port. */
export interface Cache {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T, ttlMs: number): void;
  delete(key: string): void;
}

export const CACHE = Symbol('Cache');
