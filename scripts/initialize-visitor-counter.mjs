import { cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");

if (!projectId || !clientEmail || !privateKey) {
  console.error("Firebase service account credentials are required.");
  process.exit(1);
}

const app = initializeApp({ projectId, credential: cert({ projectId, clientEmail, privateKey }) });
const db = getFirestore(app);
const counter = db.doc("analytics/visitorCounter");

try {
  console.log(`Project: ${projectId}`);
  if (!process.argv.includes("--apply")) {
    const snapshot = await counter.get();
    console.log(snapshot.exists ? `Already initialized: ${snapshot.get("total")}` : "Not initialized. Use --apply to create the baseline.");
  } else {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(counter);
      if (snapshot.exists) throw new Error("Counter already exists; refusing to overwrite it.");
      transaction.create(counter, { total: 50130, initializedAt: FieldValue.serverTimestamp() });
    });
    console.log("Visitor baseline initialized to 50130.");
  }
} catch (error) {
  console.error("Visitor baseline migration failed:", error.message);
  process.exitCode = 1;
} finally {
  await db.terminate();
}
