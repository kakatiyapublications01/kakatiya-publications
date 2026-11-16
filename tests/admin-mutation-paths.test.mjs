import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => readFileSync(join(root, relativePath), "utf8");

/**
 * The eight privileged mutation paths: four per admin page. Each one must go
 * through a Server Action and must never fall back to a client-SDK write.
 */
const PAGES = {
  "app/admin/announcements/page.tsx": {
    module: "@/lib/firebase/announcements",
    readHelper: "getAllAnnouncementsAdmin",
    forbidden: [
      "createAnnouncement",
      "updateAnnouncement",
      "toggleAnnouncementActive",
      "deleteAnnouncement",
    ],
    handlers: {
      handleSubmit: "createAnnouncementAction(idToken,",
      handleEditSubmit: "updateAnnouncementAction(editIdToken,",
      handleToggleActive: "toggleAnnouncementActiveAction(idToken,",
      handleDelete: "deleteAnnouncementAction(idToken,",
    },
  },
  "app/admin/stories/page.tsx": {
    module: "@/lib/firebase/stories",
    readHelper: "getAllStoriesAdmin",
    forbidden: ["createStory", "updateStory", "updateStoryStatus", "deleteStory"],
    handlers: {
      handleSubmit: "createStoryAction(idToken,",
      handleEditSubmit: "updateStoryAction(editIdToken,",
      handleStatusChange: "updateStoryStatusAction(idToken,",
      handleDelete: "deleteStoryAction(idToken,",
    },
  },
};

function handlerBody(source, name) {
  const start = source.indexOf(`const ${name} = async`);
  assert.notEqual(start, -1, `handler ${name} not found`);
  const end = source.indexOf("\n  };", start);
  assert.notEqual(end, -1, `handler ${name} is not terminated as expected`);
  return source.slice(start, end);
}

function moduleImport(source, moduleName) {
  const match = source.match(
    new RegExp(`(?:^|\\n)import\\s*\\{([^}]*)\\}\\s*from\\s*"${moduleName}";`)
  );
  assert.ok(match, `missing import from ${moduleName}`);
  return match[1];
}

test("admin pages import only the read helper from their Firestore module", () => {
  for (const [file, spec] of Object.entries(PAGES)) {
    const imported = moduleImport(read(file), spec.module)
      .split(",")
      .map((name) => name.trim())
      .filter(Boolean);

    assert.deepEqual(imported, [spec.readHelper], `${file} imports write helpers`);
  }
});

test("all eight mutation handlers call their Server Action with a fresh ID token", () => {
  let handlers = 0;

  for (const [file, spec] of Object.entries(PAGES)) {
    const source = read(file);

    for (const [name, call] of Object.entries(spec.handlers)) {
      handlers += 1;
      const body = handlerBody(source, name);

      assert.ok(
        body.includes("await getAdminIdToken()"),
        `${file}:${name} does not fetch a fresh ID token`
      );
      assert.ok(body.includes(call), `${file}:${name} does not call ${call}`);
      assert.ok(
        body.indexOf("await getAdminIdToken()") < body.indexOf(call),
        `${file}:${name} calls the action before obtaining a token`
      );
    }
  }

  assert.equal(handlers, 8, `expected 8 mutation handlers, found ${handlers}`);
});

test("no mutation handler falls back to a direct client Firestore write", () => {
  for (const [file, spec] of Object.entries(PAGES)) {
    const source = read(file);

    for (const [name] of Object.entries(spec.handlers)) {
      const body = handlerBody(source, name);

      for (const helper of spec.forbidden) {
        assert.ok(
          !new RegExp(`\\b${helper}\\s*\\(`).test(body),
          `${file}:${name} still calls ${helper}()`
        );
      }
      assert.doesNotMatch(
        body,
        /\b(addDoc|setDoc|updateDoc|deleteDoc)\s*\(/,
        `${file}:${name} performs a raw Firestore write`
      );
    }

    assert.doesNotMatch(
      source,
      /client-side Firestore|Client Firestore/i,
      `${file} still advertises a client-side fallback`
    );
  }
});

test("failed mutations report an error and never show success", () => {
  for (const [file, spec] of Object.entries(PAGES)) {
    const source = read(file);

    for (const [name] of Object.entries(spec.handlers)) {
      const body = handlerBody(source, name);

      // Every action response must be checked before the success toast.
      const check = body.indexOf("if (!res.success)") !== -1
        ? body.indexOf("if (!res.success)")
        : body.indexOf("if (!actionResult.success)");
      assert.notEqual(check, -1, `${file}:${name} does not check the action result`);

      const success = body.indexOf("showSuccess(");
      assert.ok(
        success === -1 || check < success,
        `${file}:${name} shows success before checking the result`
      );
    }
  }
});
