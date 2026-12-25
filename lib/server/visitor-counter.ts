import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";

export const VISITOR_COUNTER_PATH = "analytics/visitorCounter";

function readTotal(data: FirebaseFirestore.DocumentData | undefined): number {
  if (!data || !Number.isSafeInteger(data.total) || data.total < 0) {
    throw new Error("Visitor counter is not initialized. Run the visitor baseline migration.");
  }
  return data.total as number;
}

export async function getVisitorTotal(db: Firestore): Promise<number> {
  const snapshot = await db.doc(VISITOR_COUNTER_PATH).get();
  return readTotal(snapshot.data());
}

// Session IDs already persist across refreshes in sessionStorage. Keep the
// deduplication record after live-session cleanup and across deployments.
export async function countVisitorSession(db: Firestore, sessionId: string, createdAt: string): Promise<number> {
  const counter = db.doc(VISITOR_COUNTER_PATH);
  const key = createHash("sha256").update(sessionId).digest("hex");
  const counted = counter.collection("countedSessions").doc(key);
  if ((await counted.get()).exists) return getVisitorTotal(db);

  return db.runTransaction(async (transaction) => {
    const counterSnapshot = await transaction.get(counter);
    const sessionSnapshot = await transaction.get(counted);
    const total = readTotal(counterSnapshot.data());
    if (sessionSnapshot.exists) return total;
    const initializedAt = counterSnapshot.get("initializedAt") as FirebaseFirestore.Timestamp | undefined;
    const sessionTime = Date.parse(createdAt);
    if (!initializedAt || !Number.isFinite(sessionTime)) {
      throw new Error("Visitor counter or session timestamp is invalid.");
    }
    if (sessionTime < initializedAt.toMillis()) {
      transaction.create(counted, { recordedAt: new Date().toISOString() });
      return total;
    }
    if (!Number.isSafeInteger(total + 1)) throw new Error("Visitor counter overflow.");

    transaction.update(counter, { total: total + 1 });
    transaction.create(counted, { countedAt: new Date().toISOString() });
    return total + 1;
  }, { maxAttempts: 10 });
}
