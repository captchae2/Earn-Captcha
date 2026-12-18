# Fix: Realtime Database PERMISSION_DENIED during registration

The previous rules file had root-level `.read: false` and `.write: false`. Realtime Database rules cascade from parent to child, so those root denials override permissions under `users/{uid}`, `accounts/{uid}`, and `referralCodes/{code}`. The corrected `database.rules.json` removes only those two root-level entries; all path-specific rules are preserved. See Firebase documentation: https://firebase.google.com/docs/database/security/core-syntax

## Publish the corrected rules (no Hosting or paid plan needed)

1. Open Firebase Console: https://console.firebase.google.com/
2. Select project `earn-captcha-4b5c1`.
3. Open **Realtime Database** and select the database whose URL is `earn-captcha-4b5c1-default-rtdb.asia-southeast1.firebasedatabase.app`.
4. Open the **Rules** tab.
5. Replace the editor contents with the full contents of this folder's `database.rules.json`.
6. Click **Publish**. Do not use test mode and do not set root `.read` or `.write` to `true`.

## Recover the account that already exists in Authentication

Do NOT register the same email again. After publishing the rules:

1. Open the existing site's `login.html`.
2. Sign in using the same email and password that created the Auth account.
3. The protected dashboard initialization calls `ensureProfile()` and creates the missing `users/{uid}`, `accounts/{uid}`, and referral code records if they do not exist.
4. In Firebase Console → Realtime Database → Data, check that `users/<your-auth-uid>` and `accounts/<your-auth-uid>` now exist.

The `PASTE_ADMIN_UID_HERE` placeholders are still present for admin-only permissions. They do not block a normal user's own registration/profile creation. After creating the intended admin account, replace these placeholders consistently as described in README_FIREBASE_SPARK.md, then publish the rules again.

## Security note

Do not replace the rules with public read/write rules. The corrected file leaves the root without blanket access and retains per-user authenticated access.
