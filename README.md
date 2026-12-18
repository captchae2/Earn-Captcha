# Earn Captcha — Firebase Spark (zero-billing) setup

This build is designed for **Firebase Spark only**. It uses:

- Firebase Authentication (email/password)
- Firebase Realtime Database
- Firebase Hosting (within Spark's no-cost quotas)

It does **not** use Cloud Functions, Firebase Storage, Cloud Firestore, or paid services.

## Important operating limits

- Firebase Realtime Database Spark quota: 1 GB stored data and 10 GB/month downloads. Keep receipt uploads small and monitor usage.
- This build stores compressed receipt data URLs directly in Realtime Database (maximum 450,000 characters per receipt). This is not Firebase Storage.
- GitHub is used as the free source-code repository. Do not use GitHub Pages for this real deposit/account website: GitHub's official Pages policy says it is not for online businesses/transaction sites and says not to use it for sensitive password transactions. Deploy the live site on Firebase Hosting instead.
- Firebase Spark does not include Cloud Functions. Therefore the browser cannot securely calculate automatic captcha rewards or commission credits. Captcha page remains practice-only; admin-reviewed deposit/withdrawal operations work through Realtime Database.
- Money transfers are manual: admin independently checks payment received; admin only marks a withdrawal paid after sending the payout manually.

## 1. Enable Authentication

Firebase Console → Authentication → Sign-in method → Email/Password → Enable.
Your already-added Authorized Domain can stay as it is. When using Firebase Hosting, add the Hosting domain (for example `PROJECT_ID.web.app`) to Authorized Domains if it is not already present.

## 2. Create your admin account

1. Deploy/preview the website on Firebase Hosting, or run it locally through a local HTTP server.
2. Open `register.html` and create the account you will use as the site administrator.
3. Firebase Console → Authentication → Users → select/copy that account's UID.
4. In `firebase-config.js`, replace `PASTE_ADMIN_UID_HERE` with the UID in `ADMIN_UID`.
5. In `database.rules.json`, replace every `PASTE_ADMIN_UID_HERE` with the exact same UID.
6. The UID is an identifier, not a password; it may be visible in your code/rules. Never share the admin password.

## 3. Deploy Realtime Database rules and Hosting on Spark

Install Node.js (LTS), then from the repository root:

```bash
npm install -g firebase-tools
firebase login
firebase use earn-captcha-4b5c1
firebase deploy --only database,hosting
```

This command deploys only Realtime Database rules and Hosting. It does not deploy Functions or Storage.

## 4. Admin panel

Open `https://PROJECT_ID.web.app/admin.html` and sign in with the admin account. The panel shows pending deposits (with uploaded receipt preview), withdrawals, and members in real time.

- Approve a deposit only after checking the payment in the relevant EasyPaisa/JazzCash/bank account. Approval activates the selected package.
- Reject a deposit if the payment cannot be verified.
- For a withdrawal, send the payout manually first, then choose “Mark paid”; this deducts the balance and marks the request paid. Reject if needed.

## 5. Receipt uploads on Spark

The payment page compresses images in the browser and writes the request summary to `depositRequests/{uid}/{requestId}` and the compressed receipt separately to `depositReceipts/{uid}/{requestId}`. The admin list loads request summaries first; it fetches the receipt only when the admin clicks “View receipt”, so each live list update does not re-download all receipt images. It accepts an image or a small PDF; the encoded receipt must remain under 450,000 characters. Prefer a cropped JPG/WebP/JPEG receipt. The admin panel shows the image or opens the PDF.

Because the receipt is stored in the database, keep files small. Do not store unrelated images or videos in Realtime Database.

## Data paths

```text
users/{uid}
accounts/{uid}
depositRequests/{uid}/{requestId}
depositReceipts/{uid}/{requestId}  # compressed receipt data; fetched only when admin opens it
withdrawalRequests/{uid}/{requestId}
referralCodes/{code}
referralAttributions/{uid}
referralStats/{uid}
newsletterSubscribers/{id}
```

## What is and is not automatic

Working on Spark in this build:

- Email/password account registration and sign-in.
- User/profile records in Realtime Database.
- Live dashboard/account listeners.
- Deposit request with receipt data saved in Realtime Database.
- Admin view of deposit details and receipt.
- Admin approval/rejection and package activation.
- Withdrawal requests and admin review/manual payout marking.

Not safely automatic with GitHub static pages + Firebase Spark alone:

- Trustworthy captcha reward crediting.
- Automatic referral commission crediting.
- Automatic EasyPaisa/JazzCash/bank payouts or automatic bank-transfer verification.

Do not award real money based only on client-side JavaScript. A malicious user can modify browser code. These features need a trusted server/API, which is not included in Spark-only hosting. For the strict zero-payment requirement, keep captcha practice-only and approve deposits/withdrawals manually. A separately hosted free-tier server might be an option later, but it would be another provider and would have its own limits.

## GitHub repository

Keep all HTML and JS files in the repository root. GitHub remains the free source repository; the live website is served by Firebase Hosting.
