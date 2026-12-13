/** Keyed, non-reversible hash for identifiers kept in memory (rate-limit keys) */
export interface Fingerprinter {
  fingerprint(value: string): string;
}

export const FINGERPRINTER = Symbol('Fingerprinter');
