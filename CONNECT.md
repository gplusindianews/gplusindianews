# Connect the app to Firebase

The frontend is configured for Firebase project **`gplusindianews-95a4b`**.
Its public Firebase web configuration is already included, and `VITE_*`
environment variables can override those defaults when needed.

Do these once. Steps 1–7 need your Firebase Console / CLI (they can't be
automated from here).

---

## 1. Create the Firebase project

1. https://console.firebase.google.com → open **`gplusindianews-95a4b`**.
2. Set the default GCP region to **`asia-south1` (Mumbai)** when prompted.
3. `.firebaserc` already selects `gplusindianews-95a4b`.

## 2. Enable Authentication (Google)

Console → **Build → Authentication → Get started → Sign-in method →** enable
**Google**. Add your domains (localhost + your Vercel domain) under
**Settings → Authorized domains**.

## 3. Create Firestore

Console → **Build → Firestore Database → Create database** → **production mode**
→ location **`asia-south1`**.

## 4. Deploy rules, indexes, and functions

```bash
npm i -g firebase-tools
firebase login
firebase use gplusindianews-95a4b

# Backend secrets (see functions/README.md)
cd functions && npm install && cd ..
firebase functions:secrets:set BUNNY_STREAM_API_KEY
firebase functions:secrets:set BUNNY_WEBHOOK_SECRET
firebase functions:secrets:set CLOUDINARY_API_KEY
firebase functions:secrets:set CLOUDINARY_API_SECRET
firebase functions:secrets:set VERCEL_REVALIDATE_SECRET
firebase functions:secrets:set PHONE_ENCRYPTION_KEY
# optional: BUNNY_TOKEN_AUTH_KEY

firebase deploy --only firestore:rules,firestore:indexes,functions
```

Set the non-secret params (`BUNNY_STREAM_LIBRARY_ID`, `BUNNY_STREAM_CDN_HOSTNAME`,
`CLOUDINARY_CLOUD_NAME`, `VERCEL_REVALIDATE_URL`) in `functions/.env` or via
params before deploying.

> **First-run tip:** the callables enforce **App Check** (step 6). To test
> before wiring App Check, add `ENFORCE_APP_CHECK=false` to `functions/.env`,
> deploy, then remove it (defaults to enforced) once App Check is set up.

## 5. Web app config → env

Console → **Project settings → General → Your apps → Web app** → copy the config
into `g+-india-news/.env.local` (see `g+-india-news/.env.example`):

```
VITE_FIREBASE_API_KEY=…
VITE_FIREBASE_AUTH_DOMAIN=gplusindianews-95a4b.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=gplusindianews-95a4b
VITE_FIREBASE_STORAGE_BUCKET=gplusindianews-95a4b.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=…
VITE_FIREBASE_APP_ID=…
VITE_FUNCTIONS_REGION=asia-south1
VITE_DEFAULT_TENANT=gplus
VITE_RECAPTCHA_SITE_KEY=…
```

**On Vercel:** the checked-in public Firebase web configuration works without
extra environment variables. Add `VITE_*` variables under **Project → Settings
→ Environment Variables** only to override those defaults, and add
`VITE_RECAPTCHA_SITE_KEY` when Firebase App Check is enabled.

## 6. App Check (reCAPTCHA v3)

1. https://www.google.com/recaptcha/admin → create a **v3** site key for your
   domains.
2. Console → **App Check** → register the Web app with that reCAPTCHA v3 key.
3. Put the site key in `VITE_RECAPTCHA_SITE_KEY`.
4. For localhost, set `VITE_APPCHECK_DEBUG=true`, run the app, copy the debug
   token printed in the console, and add it under App Check → **Manage debug
   tokens**.

## 7. Seed the tenant, districts, demo accounts, and your superadmin

`functions/scripts/seed.mjs` writes everything the app needs. Run it from
`functions/` — its `node_modules` already has `firebase-admin`:

```bash
cd functions && npm install
export GOOGLE_APPLICATION_CREDENTIALS=/path/to/service-account.json

# tenant + 6 districts + 5 categories + one demo account per role
npm run seed

# the same, and promote your own Google account to superadmin
npm run seed -- --promote=you@example.com

# only the promotion, no demo accounts
npm run seed -- --promote=you@example.com --skip-demo
```

The service-account JSON comes from **Project settings → Service accounts →
Generate new private key**. Re-running is safe: every write merges and existing
accounts are reused.

Demo accounts are `superadmin@demo.gplusindianews.in` … `viewer@demo.gplusindianews.in`
(one per role), password `GplusDemo!2026` unless you set `DEMO_PASSWORD`. They
sign in with email/password, so enable that provider under **Authentication →
Sign-in method** if you want to use them. Delete them before going public.

> `--promote` needs the account to exist in Firebase Auth, so **sign in with
> Google once first**, then run it. Sign out and back in afterwards for the new
> role to load.

### Doing it by hand instead

<details>
<summary>Manual Firestore console equivalent</summary>



`getFeed` needs a tenant + district to exist. In the Firestore console, add:

- `tenants/gplus` → `{ name, slug: "gplus", brandColor: "#C8102E", tagline: "Sach Ka Saamna, Sach Ke Sath", districts: ["durgapur"], status: "active", createdAt: <now> }`
- `districts/durgapur` → `{ tenantId: "gplus", name: "Durgapur", nameLocal: {}, stateId: "west-bengal", geohashPrefix: "", videoCount: 0, status: "active" }`

Then sign in once (creates `users/{uid}` + a viewer membership), and in the
console upgrade yourself to superadmin:

- `memberships/{yourUid}_gplus` → set `role: "superadmin"`, `status: "active"`

`status: "active"` is not optional — without it the app reads your role as
`viewer`.

</details>

After that you can create tenants/districts/reporters from the app and via the
admin functions.

---

## What's wired

- **Auth:** the sign-in screen's "Continue with Google" runs real Firebase
  Google sign-in when configured.
- **Feed:** the portal loads a district's published videos via `getFeed`,
  falling back to sample data when empty/unconfigured.
- **Callables** (`src/api.ts`): claimHandle, createUploadTicket, toggleLike,
  recordView, getAds, recordAdEvent, getCategories, getAdPlacements, advertiser
  functions — ready to call from the UI.

Video upload (Bunny TUS), moderation and advertiser writes flow through the
already-deployed Cloud Functions once the above is in place.
Deployment update.
Google login updated.
deploy latest fixes
Commit changes
deploy all latest fixes
deploy signup fix
