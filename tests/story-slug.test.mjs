import test from "node:test";
import assert from "node:assert/strict";
import { reserveStorySlug, resolvePublicStorySlug } from "../lib/server/story-slug.mjs";

// Optimistic transaction harness: both callbacks read one version, then one commit
// wins; stale commits retry, matching Firestore's transaction conflict behavior.
class Store {
  docs = new Map(); reservations = new Map(); version = 0; queue = Promise.resolve();
  async run(callback) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const version = this.version;
      const writes = new Map(); const reservationWrites = new Map();
      const tx = { getReservation: async (slug) => this.reservations.get(slug) ?? null,
        getLegacySlugOwner: async (slug, exceptId) => [...this.docs].find(([id, row]) => id !== exceptId && row.slug === slug)?.[0] ?? null,
        setReservation: (slug, id) => reservationWrites.set(slug, id),
        deleteReservation: (slug, id) => { if (this.reservations.get(slug) === id) reservationWrites.set(slug, null); },
        set: (id, row) => writes.set(id, row), update: (id, row) => writes.set(id, { ...this.docs.get(id), ...row }), delete: (id) => writes.set(id, null) };
      const result = await callback(tx);
      let committed = false;
      const prior = this.queue;
      let release;
      this.queue = new Promise((resolve) => { release = resolve; });
      await prior;
      try {
        if (this.version === version) {
          for (const [slug, id] of reservationWrites) {
            if (id === null) this.reservations.delete(slug);
            else this.reservations.set(slug, id);
          }
          for (const [id, row] of writes) {
            if (row === null) this.docs.delete(id);
            else this.docs.set(id, row);
          }
          this.version++;
          committed = true;
        }
      }
      finally { release(); }
      if (committed) return result;
    }
    throw new Error("transaction retry limit exceeded");
  }
  async create(id, title, supplied) {
    return this.run(async (tx) => { const slug = await reserveStorySlug(tx, title, supplied, id); tx.set(id, { id, title, slug, status: "published" }); return slug; });
  }
}

test("concurrent same-title creates commit distinct slugs and preserve both docs", async () => {
  const db = new Store();
  const results = await Promise.all([db.create("a", "Same Headline"), db.create("b", "Same Headline")]);
  assert.deepEqual(new Set(results), new Set(["same-headline", "same-headline-1"]));
  assert.equal(db.docs.size, 2);
  assert.deepEqual(new Set([...db.docs.values()].map((row) => row.slug)), new Set(results));
  for (const [slug, owner] of db.reservations) assert.equal(db.docs.get(owner).slug, slug);
});

test("duplicate manually supplied slug rejects without replacing owner", async () => {
  const db = new Store(); await db.create("a", "First", "shared-link");
  await assert.rejects(db.create("b", "Second", "shared-link"), /already in use/);
  assert.equal(db.docs.size, 1); assert.equal(db.docs.get("a").title, "First");
});

test("edit without a slug keeps its existing slug", async () => {
  const db = new Store(); await db.create("a", "First", "original");
  await db.run(async (tx) => { tx.update("a", { title: "Retitled" }); });
  assert.equal(db.docs.get("a").slug, "original");
});

test("slug update collision rejects without modifying either story", async () => {
  const db = new Store(); await db.create("a", "First", "first"); await db.create("b", "Second", "second");
  await assert.rejects(db.run(async (tx) => { const slug = await reserveStorySlug(tx, "First", "second", "a"); tx.update("a", { slug }); }), /already in use/);
  assert.equal(db.docs.get("a").slug, "first"); assert.equal(db.docs.get("b").slug, "second");
});

test("legacy ID lookup resolves published docs and hides draft or archived docs", async () => {
  const records = new Map([["legacy", { id: "legacy", status: "published" }], ["draft", { id: "draft", status: "draft" }], ["archived", { id: "archived", status: "archived" }]]);
  const byId = async (id) => records.get(id) || null;
  const bySlug = async () => null;
  assert.equal((await resolvePublicStorySlug("legacy", byId, bySlug)).id, "legacy");
  assert.equal(await resolvePublicStorySlug("draft", byId, bySlug), null);
  assert.equal(await resolvePublicStorySlug("archived", byId, bySlug), null);
});

test("reservations record the owning story and reject a different owner", async () => {
  const db = new Store(); await db.create("owner", "Owner", "owned");
  assert.equal(db.reservations.get("owned"), "owner");
  await assert.rejects(db.create("intruder", "Intruder", "owned"), /already in use/);
  assert.equal(db.reservations.get("owned"), "owner");
});

test("changing slug atomically reserves new slug and releases only owned old reservation", async () => {
  const db = new Store(); await db.create("a", "A", "old-a"); await db.create("b", "B", "old-b");
  await db.run(async (tx) => {
    const oldOwner = await tx.getReservation("old-a");
    const next = await reserveStorySlug(tx, "A", "new-a", "a");
    if (oldOwner === "a") tx.deleteReservation("old-a", "a");
    tx.update("a", { slug: next });
  });
  assert.equal(db.reservations.has("old-a"), false);
  assert.equal(db.reservations.get("new-a"), "a");
  assert.equal(db.reservations.get("old-b"), "b");
  assert.equal(db.docs.get("a").slug, "new-a");
});

test("legacy story slug without reservation is safely initialized on edit", async () => {
  const db = new Store();
  db.docs.set("legacy", { id: "legacy", title: "Legacy", slug: "legacy-url", status: "published" });
  await db.run(async (tx) => {
    const owner = await tx.getReservation("legacy-url");
    if (owner === null) tx.setReservation("legacy-url", "legacy");
    tx.update("legacy", { title: "Edited" });
  });
  assert.equal(db.docs.get("legacy").slug, "legacy-url");
  assert.equal(db.reservations.get("legacy-url"), "legacy");
});

test("missing current reservation is not released or replaced when another story owns it", async () => {
  const db = new Store();
  db.docs.set("legacy", { id: "legacy", title: "Legacy", slug: "legacy-url", status: "published" });
  db.reservations.set("legacy-url", "other");
  await db.run(async (tx) => {
    const owner = await tx.getReservation("legacy-url");
    if (owner === null) tx.setReservation("legacy-url", "legacy");
    tx.update("legacy", { title: "Edited" });
  });
  assert.equal(db.reservations.get("legacy-url"), "other");
  assert.equal(db.docs.get("legacy").slug, "legacy-url");
});

test("failed transaction rolls back slug reservation and story document", async () => {
  const db = new Store();
  await assert.rejects(db.run(async (tx) => {
    const slug = await reserveStorySlug(tx, "Rollback", undefined, "failed");
    tx.set("failed", { id: "failed", slug });
    throw new Error("simulated transaction failure");
  }), /simulated transaction failure/);
  assert.equal(db.docs.has("failed"), false);
  assert.equal(db.reservations.has("rollback"), false);
});

test("deleting a story releases only its own reservation", async () => {
  const db = new Store(); await db.create("owned", "Owned", "owned-slug");
  await db.run(async (tx) => { const owner = await tx.getReservation("owned-slug"); if (owner === "owned") tx.deleteReservation("owned-slug", "owned"); tx.delete("owned"); });
  assert.equal(db.reservations.has("owned-slug"), false);
  assert.equal(db.docs.has("owned"), false);
});

test("new story cannot claim slug held by legacy story without reservation", async () => {
  const db = new Store(); db.docs.set("legacy", { id: "legacy", title: "Old", slug: "claimed", status: "published" });
  await assert.rejects(db.create("new", "New", "claimed"), /already in use/);
  assert.equal(db.reservations.has("claimed"), false);
  assert.equal(db.docs.has("new"), false);
});

test("generated slug skips an unreserved legacy slug", async () => {
  const db = new Store(); db.docs.set("legacy", { id: "legacy", title: "Old", slug: "same-title", status: "published" });
  assert.equal(await db.create("new", "Same Title"), "same-title-1");
  assert.equal(db.reservations.get("same-title-1"), "new");
});

test("updating legacy story excludes its own document from collision checks", async () => {
  const db = new Store(); db.docs.set("legacy", { id: "legacy", title: "Old", slug: "own-slug", status: "published" });
  await db.run(async (tx) => {
    const slug = await reserveStorySlug(tx, "Old", "own-slug", "legacy");
    tx.update("legacy", { slug });
  });
  assert.equal(db.reservations.get("own-slug"), "legacy");
  assert.equal(db.docs.get("legacy").slug, "own-slug");
});

test("manual slug colliding with unreserved legacy story is rejected", async () => {
  const db = new Store(); db.docs.set("legacy", { id: "legacy", title: "Old", slug: "manual", status: "published" });
  await assert.rejects(db.create("new", "New", "manual"), /already in use/);
  assert.equal(db.docs.get("legacy").title, "Old");
  assert.equal(db.reservations.has("manual"), false);
});
