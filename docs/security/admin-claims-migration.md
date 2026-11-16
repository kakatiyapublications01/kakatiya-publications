# Admin authorization migration (email whitelist → custom claim)

Phase 1 changed the repository to authorize administrators **only** by the
server-issued `admin: true` Firebase custom claim. The email allowlists were
removed from:

- `firestore.rules`
- `storage.rules`
- `lib/firebase/auth.ts`
- `components/admin/admin-guard.tsx`
- `app/admin/login/page.tsx`

Deployment was **not** performed. Until the steps below are completed, the
deployed rules may still accept the old email whitelist; that is a separate,
manual Firebase Console/#release action owned by the project owner.

## Why this order matters

If the updated rules are deployed before every administrator account has the
claim, those administrators are locked out of all admin reads/writes.

## Prerequisites

- Access to the Firebase project `kakatiyapublications-7c846`.
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` in
  `.env.local` (never commit this file).
- The list of legitimate administrator accounts. Do not guess.

## Safe migration steps

1. **Inventory.** In Firebase Console → Authentication, list the accounts that
   should be administrators. Confirm each address is intended and verified.
2. **Grant claims while the old rules are still deployed.** For each account:
   ```bash
   node scripts/set-admin.js admin@example.com
   ```
   The script now merges existing custom claims instead of replacing them.
3. **Verify the claim.** The script prints the updated custom claims. Confirm
   `admin: true` for every intended account and `false`/absent for everyone
   else.
4. **Refresh sessions.** Each administrator must sign out and sign back in (or
   hard-refresh the admin dashboard) so the client obtains a token containing
   the new claim.
5. **Smoke test in production.** Sign in as each administrator and confirm the
   dashboard, magazines, stories, announcements and analytics pages load.
   Confirm a non-admin account is rejected. (Matrimony is a separate release and
   is not expected to exist yet.)
6. **Deploy the updated rules.** Use the owner-approved process
   (`firebase deploy --only firestore:rules,storage` or
   `node scripts/deploy-rules.mjs`) **only after step 5 passes**.
7. **Re-test.** Repeat step 5 against the deployed rules.
8. **Revoke stale access.** If any former administrator still has an account,
   disable it in Firebase Authentication.

## Rollback

Firebase keeps previous rulesets. If an intended administrator is locked out:

1. Re-run `node scripts/set-admin.js <their-email>` and have them sign in again.
2. If the claim cannot be established, restore the previous Firestore/Storage
   release in Firebase Console → Rules, then investigate before re-deploying.

Do **not** reintroduce email-string authorization as a permanent workaround.

## Decommissioned endpoint

`POST /api/admin/set-claim` was removed. Claim assignment is now operator-only
through the scripts above. The removed endpoint required no authentication and
could grant the admin claim to any account matching a hard-coded email.
