import test from "node:test";
import assert from "node:assert/strict";
import {
  AuthorizationError,
  MAX_ID_TOKEN_LENGTH,
  authorizeAdmin,
  isWellFormedIdToken,
} from "../lib/server/authorization.ts";

const VALID_SHAPE =
  "aaaaaaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbbbbbb.cccccccccccccccccccccccccc";

function verifierReturning(result) {
  return async () => result;
}

test("rejects a missing token without calling the verifier", async () => {
  let calls = 0;
  await assert.rejects(
    authorizeAdmin(undefined, async () => {
      calls += 1;
      return { ok: true, admin: true };
    }),
    (err) => err instanceof AuthorizationError && err.reason === "missing"
  );
  await assert.rejects(authorizeAdmin("", verifierReturning({ ok: true, admin: true })));
  assert.equal(calls, 0);
});

test("rejects a malformed token without calling the verifier", async () => {
  let calls = 0;
  await assert.rejects(
    authorizeAdmin("not-a-jwt", async () => {
      calls += 1;
      return { ok: true, admin: true };
    }),
    (err) => err instanceof AuthorizationError && err.reason === "malformed"
  );
  assert.equal(calls, 0);
  assert.equal(isWellFormedIdToken(VALID_SHAPE), true);
  assert.equal(isWellFormedIdToken("aaa.bbb"), false);
  assert.equal(isWellFormedIdToken({}), false);
});

test("rejects an expired or invalid token", async () => {
  for (const reason of ["expired", "invalid"]) {
    await assert.rejects(
      authorizeAdmin(VALID_SHAPE, verifierReturning({ ok: false, reason })),
      (err) => err instanceof AuthorizationError && err.reason === reason
    );
  }
});

test("rejects an authenticated caller without the admin claim", async () => {
  let reachedPrivilegedCode = false;
  await assert.rejects(
    (async () => {
      await authorizeAdmin(VALID_SHAPE, verifierReturning({ ok: true, admin: false }));
      reachedPrivilegedCode = true;
    })(),
    (err) => err instanceof AuthorizationError && err.reason === "forbidden"
  );
  assert.equal(reachedPrivilegedCode, false);
});

test("allows a verified caller with the admin claim", async () => {
  let reachedPrivilegedCode = false;
  await authorizeAdmin(VALID_SHAPE, verifierReturning({ ok: true, admin: true }));
  reachedPrivilegedCode = true;
  assert.equal(reachedPrivilegedCode, true);
});

test("returns the verified token payload directly", async () => {
  const decoded = { uid: "admin-uid", admin: true };
  const token = await authorizeAdmin(
    VALID_SHAPE,
    verifierReturning({ ok: true, admin: true, token: decoded })
  );
  assert.equal(token, decoded);
});

test("token length policy accommodates large custom claims", () => {
  const bigClaimsToken = `a.${"b".repeat(8000)}.c`;
  assert.ok(bigClaimsToken.length > 4096, "fixture should exceed the old 4096 cap");
  assert.equal(isWellFormedIdToken(bigClaimsToken), true);

  // The cap still rejects genuinely oversized input before the SDK round-trip.
  const oversized = `a.${"b".repeat(MAX_ID_TOKEN_LENGTH)}.c`;
  assert.equal(isWellFormedIdToken(oversized), false);
});
