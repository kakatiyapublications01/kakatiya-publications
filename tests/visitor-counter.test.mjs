import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import ts from "typescript";

const source = await readFile(new URL("../lib/server/visitor-counter.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { countVisitorSession, getVisitorTotal, VISITOR_COUNTER_PATH } =
  await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

// Model Firestore's serialized transactions and atomic commits.
function createDatabase() {
  const documents = new Map([[VISITOR_COUNTER_PATH, {
    total: 50130,
    initializedAt: { toMillis: () => Date.parse("2026-01-01T00:00:00Z") },
  }]]);
  let pending = Promise.resolve();
  const snapshot = (path) => ({
    exists: documents.has(path),
    data: () => documents.get(path),
    get: (field) => documents.get(path)?.[field],
  });
  const ref = (path) => ({
    path,
    get: async () => snapshot(path),
    collection: (name) => ({ doc: (id) => ref(`${path}/${name}/${id}`) }),
  });
  return {
    documents,
    doc: ref,
    runTransaction(callback) {
      const result = pending.then(async () => {
        const writes = [];
        const value = await callback({
          get: async (reference) => snapshot(reference.path),
          update: (reference, data) => writes.push(() =>
            documents.set(reference.path, { ...documents.get(reference.path), ...data })),
          create: (reference, data) => writes.push(() => {
            assert.equal(documents.has(reference.path), false);
            documents.set(reference.path, data);
          }),
        });
        writes.forEach((write) => write());
        return value;
      });
      pending = result.catch(() => {});
      return result;
    },
  };
}

test("baseline, refresh, restart and concurrent sessions", async () => {
  const db = createDatabase();
  const createdAt = "2026-01-02T00:00:00Z";
  assert.equal(await getVisitorTotal(db), 50130);
  assert.equal(await countVisitorSession(db, "first", createdAt), 50131);
  assert.equal(await countVisitorSession(db, "first", createdAt), 50131);
  const sessions = Array.from({ length: 50 }, (_, i) => `session-${i}`);
  await Promise.all([...sessions, ...sessions].map((id) => countVisitorSession(db, id, createdAt)));
  assert.equal(await getVisitorTotal(db), 50181);
  // A fresh client using the same backing store sees the persisted count.
  assert.equal(await getVisitorTotal({ doc: db.doc }), 50181);
});

test("pre-baseline sessions and missing counters do not increment", async () => {
  const db = createDatabase();
  assert.equal(await countVisitorSession(db, "old", "2025-12-31T00:00:00Z"), 50130);
  assert.equal(await countVisitorSession(db, "old", "2026-01-02T00:00:00Z"), 50130);
  db.documents.delete(VISITOR_COUNTER_PATH);
  await assert.rejects(countVisitorSession(db, "new", "2026-01-02T00:00:00Z"));
});
