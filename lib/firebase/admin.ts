import { getApps, initializeApp, cert, App } from "firebase-admin/app";
import { getAuth, DecodedIdToken } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import {
  authorizeAdmin,
  AuthorizationError,
} from "@/lib/server/authorization";

function getAdminApp(): App {
  const existingApps = getApps();
  if (existingApps.length > 0) {
    return existingApps[0];
  }

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY
    ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n")
    : undefined;

  if (clientEmail && privateKey && projectId) {
    return initializeApp({
      credential: cert({
        projectId,
        clientEmail,
        privateKey,
      }),
    });
  }

  return initializeApp({
    projectId: projectId || "kakatiyapublications-7c846",
  });
}

export const adminApp = getAdminApp();
export const adminAuth = getAuth(adminApp);
export const adminDb = getFirestore(adminApp);

/**
 * Verifies a Firebase ID token and requires the server-issued `admin` claim.
 * Checks revocation and rejects missing, malformed, expired, or non-admin
 * tokens. This is the single authorization gate for privileged server code.
 */
export async function requireAdmin(idToken: unknown): Promise<DecodedIdToken> {
  return authorizeAdmin(idToken, async (token) => {
    try {
      // `true` checks revocation as well as signature and expiry.
      const decoded = await adminAuth.verifyIdToken(token, true);
      return { ok: true, admin: decoded.admin === true, token: decoded };
    } catch (err: unknown) {
      const code =
        typeof err === "object" && err !== null && "code" in err
          ? String((err as { code?: unknown }).code ?? "")
          : "";
      return {
        ok: false,
        reason: code === "auth/id-token-expired" ? "expired" : "invalid",
      };
    }
  });
}

export async function verifyAdminIdToken(idToken: unknown): Promise<{
  isValid: boolean;
  token?: DecodedIdToken;
  error?: string;
}> {
  try {
    const token = await requireAdmin(idToken);
    return { isValid: true, token };
  } catch (err: unknown) {
    return {
      isValid: false,
      error: err instanceof AuthorizationError ? err.message : "Token verification failed.",
    };
  }
}

export async function verifyAdminToken(authHeader?: string | null): Promise<{
  isValid: boolean;
  token?: DecodedIdToken;
  error?: string;
}> {
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return { isValid: false, error: "Missing or malformed Authorization header." };
  }

  const idToken = authHeader.slice("Bearer ".length).trim();
  if (!idToken) {
    return { isValid: false, error: "No bearer token provided." };
  }

  return verifyAdminIdToken(idToken);
}
