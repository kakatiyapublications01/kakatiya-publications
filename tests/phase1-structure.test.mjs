import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => readFileSync(join(root, relativePath), "utf8");

const ACTION_FILES = ["app/actions/announcements.ts", "app/actions/stories.ts"];

function extractActionBodies(source) {
  const starts = [...source.matchAll(/export async function (\w+Action)\(/g)];
  return starts.map((match, index) => {
    const start = match.index;
    const end =
      index + 1 < starts.length ? starts[index + 1].index : source.length;
    return { name: match[1], body: source.slice(start, end) };
  });
}

test("every exported Server Action requires an idToken parameter", () => {
  for (const file of ACTION_FILES) {
    const actions = extractActionBodies(read(file));
    assert.ok(actions.length > 0, `${file} exports no actions`);
    for (const action of actions) {
      assert.match(
        action.body,
        /export async function \w+Action\(\s*idToken: string,/,
        `${file}:${action.name} must take idToken first`
      );
    }
  }
});

test("every exported Server Action verifies admin authorization before mutating", () => {
  const names = [];
  for (const file of ACTION_FILES) {
    const actions = extractActionBodies(read(file));
    for (const action of actions) {
      names.push(action.name);
      assert.match(
        action.body,
        /await requireAdmin\(idToken\)/,
        `${file}:${action.name} is missing requireAdmin(idToken)`
      );
      // Authorization must appear before the Firestore Admin write.
      const authIndex = action.body.indexOf("await requireAdmin(idToken)");
      const writeIndex = action.body.indexOf("adminDb.collection");
      assert.ok(
        authIndex !== -1 && writeIndex !== -1 && authIndex < writeIndex,
        `${file}:${action.name} writes before authorizing`
      );
    }
  }
  assert.equal(names.length, 8, `expected 8 actions, found ${names.length}`);
});

test("admin pages pass a freshly fetched ID token to every action call", () => {
  const expectations = {
    "app/admin/announcements/page.tsx": [
      "createAnnouncementAction(idToken, {",
      "updateAnnouncementAction(editIdToken,",
      "toggleAnnouncementActiveAction(idToken,",
      "deleteAnnouncementAction(idToken,",
    ],
    "app/admin/stories/page.tsx": [
      "createStoryAction(idToken, {",
      "updateStoryAction(editIdToken,",
      "updateStoryStatusAction(idToken,",
      "deleteStoryAction(idToken,",
    ],
  };

  for (const [file, calls] of Object.entries(expectations)) {
    const source = read(file);
    for (const call of calls) {
      assert.ok(source.includes(call), `${file} is missing: ${call}`);
    }
  }
});

test("the public admin-claim grant endpoint is removed", () => {
  assert.equal(existsSync(join(root, "app/api/admin/set-claim/route.ts")), false);
});

test("email-based admin authorization is gone from rules and auth code", () => {
  for (const file of ["firestore.rules", "storage.rules"]) {
    const source = read(file);
    assert.doesNotMatch(source, /token\.email\s*==/, `${file} still authorizes by email`);
    assert.match(source, /request\.auth\.token\.admin == true/, `${file} lost the admin claim check`);
  }

  for (const file of [
    "lib/firebase/auth.ts",
    "components/admin/admin-guard.tsx",
    "app/admin/login/page.tsx",
  ]) {
    const source = read(file);
    assert.doesNotMatch(source, /ADMIN_EMAILS/, `${file} still contains ADMIN_EMAILS`);
  }
});
