/**
 * Pure authorization policy shared by privileged server code.
 *
 * This module intentionally has no runtime dependencies so the decision logic
 * can be unit-tested without initializing Firebase or Next.js.
 */

export type AdminTokenFailureReason =
  | "missing"
  | "malformed"
  | "invalid"
  | "expired"
  | "forbidden";

export type AdminTokenVerification<TToken> =
  | { ok: true; admin: boolean; token: TToken }
  | { ok: false; reason: "invalid" | "expired" };

export type AdminTokenVerifier<TToken> = (
  idToken: string
) => Promise<AdminTokenVerification<TToken>>;

export class AuthorizationError extends Error {
  reason: AdminTokenFailureReason;

  constructor(reason: AdminTokenFailureReason) {
    super("Unauthorized.");
    this.name = "AuthorizationError";
    this.reason = reason;
  }
}

/**
 * Upper bound for a Firebase ID token string.
 *
 * Real ID tokens are ~1 KB. The cap exists only to refuse oversized input
 * before a signature-verification round-trip, so it is deliberately generous:
 * it must never reject a legitimate admin whose account carries large custom
 * claims (a 4 KB cap did exactly that).
 */
export const MAX_ID_TOKEN_LENGTH = 16 * 1024;

/**
 * A Firebase ID token is a JWT: three non-empty base64url segments.
 * Signature, expiry and revocation are verified by the Admin SDK; this only
 * rejects obviously malformed or oversized input.
 */
export function isWellFormedIdToken(value: unknown): value is string {
  if (typeof value !== "string") return false;

  const token = value.trim();
  if (token.length < 20 || token.length > MAX_ID_TOKEN_LENGTH) return false;

  const parts = token.split(".");
  return parts.length === 3 && parts.every((part) => part.length > 0);
}

/**
 * Resolves with the verified token payload only when the caller presented a
 * well-formed, verifiable ID token whose server-issued `admin` custom claim is
 * exactly `true`. The payload is returned directly so callers never need a
 * closure variable or an unsafe cast.
 */
export async function authorizeAdmin<TToken>(
  idToken: unknown,
  verify: AdminTokenVerifier<TToken>
): Promise<TToken> {
  if (typeof idToken !== "string" || idToken.trim() === "") {
    throw new AuthorizationError("missing");
  }

  if (!isWellFormedIdToken(idToken)) {
    throw new AuthorizationError("malformed");
  }

  const result = await verify(idToken.trim());
  if (!result.ok) {
    throw new AuthorizationError(result.reason);
  }

  if (result.admin !== true) {
    throw new AuthorizationError("forbidden");
  }

  return result.token;
}
