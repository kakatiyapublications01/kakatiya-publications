import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  User,
  getIdTokenResult,
} from "firebase/auth";
import { auth } from "./config";

export async function loginAdmin(email: string, pass: string): Promise<{ user: User; isAdmin: boolean }> {
  const credential = await signInWithEmailAndPassword(auth, email, pass);
  const tokenResult = await getIdTokenResult(credential.user, true);
  const isAdmin = Boolean(tokenResult.claims?.admin);

  return {
    user: credential.user,
    isAdmin,
  };
}

export async function logoutAdmin(): Promise<void> {
  await signOut(auth);
}

export async function verifyUserAdminClaim(user: User | null): Promise<boolean> {
  if (!user) return false;
  try {
    // refresh: true asks Firebase for the current server-issued claims.
    const tokenResult = await getIdTokenResult(user, true);
    return tokenResult.claims?.admin === true;
  } catch (error) {
    console.error("Error verifying admin claim:", error);
    return false;
  }
}

/**
 * Returns a fresh ID token for the signed-in administrator.
 * This token is passed to Server Actions, which verify it server-side.
 * It grants nothing by itself; the server checks the `admin` claim.
 */
export async function getAdminIdToken(): Promise<string> {
  await ensureAdminAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error("You must be signed in as an administrator.");
  }
  return user.getIdToken();
}

export function subscribeAuthState(callback: (user: User | null, isAdmin: boolean) => void) {
  return onAuthStateChanged(auth, async (user) => {
    if (user) {
      // Privileges come exclusively from verified server-issued custom claims.
      const isAdmin = await verifyUserAdminClaim(user);
      callback(user, isAdmin);
    } else {
      callback(null, false);
    }
  });
}

export async function ensureAdminAuth(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if (typeof auth.authStateReady === "function") {
      await auth.authStateReady();
    }
    if (auth.currentUser) {
      await auth.currentUser.getIdToken(true);
    }
  } catch (error) {
    console.warn("ensureAdminAuth token refresh error:", error);
  }
}
