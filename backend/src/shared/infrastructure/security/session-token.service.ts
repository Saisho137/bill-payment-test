import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export interface Session {
  /** Random identifier, never logged nor used raw as a rate-limit key */
  readonly id: string;
  readonly expiresAt: Date;
}

export interface IssuedSession {
  readonly token: string;
  readonly session: Session;
}

const ID_BYTES = 32;

/**
 * Stateless anonymous sessions: `<id>.<expiresAtSeconds>.<hmac>`. Nothing is stored, the HMAC
 * proves the token was issued here and was not tampered with, and it expires on its own.
 */
export class SessionTokenService {
  private readonly secret: Buffer;

  constructor(
    secret: string,
    private readonly ttlMs: number,
    private readonly now: () => number = Date.now
  ) {
    this.secret = Buffer.from(secret);
  }

  issue(): IssuedSession {
    const id = randomBytes(ID_BYTES).toString('base64url');
    const expiresAtSeconds = Math.floor((this.now() + this.ttlMs) / 1000);
    const payload = `${id}.${expiresAtSeconds}`;
    return {
      token: `${payload}.${this.sign(payload)}`,
      session: { id, expiresAt: new Date(expiresAtSeconds * 1000) }
    };
  }

  verify(token: string | undefined): Session | null {
    const [id, expiresAt, signature, ...rest] = token?.split('.') ?? [];
    if (!id || !expiresAt || !signature || rest.length > 0 || !/^\d+$/.test(expiresAt)) {
      return null;
    }
    const expected = Buffer.from(this.sign(`${id}.${expiresAt}`));
    const received = Buffer.from(signature);
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
      return null;
    }
    const expiresAtMs = Number(expiresAt) * 1000;
    return expiresAtMs > this.now() ? { id, expiresAt: new Date(expiresAtMs) } : null;
  }

  /** Keyed hash for identifiers kept in memory (rate-limit keys): not reversible without the key */
  fingerprint(value: string): string {
    return this.sign(`fp:${value}`);
  }

  private sign(payload: string): string {
    return createHmac('sha256', this.secret).update(payload).digest('base64url');
  }
}
