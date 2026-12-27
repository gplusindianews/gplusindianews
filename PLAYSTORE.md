# Publishing G+ India News on the Google Play Store

The app ships as a **Trusted Web Activity (TWA)**: the live PWA at
https://gplusindianews.vercel.app wrapped in a thin Android app. Users get a
real Play Store install; every code change you deploy to Vercel updates the
app instantly — no new APK per release.

Everything repo-side is already in place:

- `manifest.webmanifest` with PNG icons (192 / 512 / maskable) — Play rejects
  SVG-only manifests
- Service worker (offline shell) — a TWA installability requirement
- `/.well-known/assetlinks.json` — Digital Asset Links (placeholder
  fingerprint, filled in at step 4)
- `twa-manifest.json` — Bubblewrap build config

What only you can do (needs your Google account + a machine with Java 17 &
Node 18+; Bubblewrap downloads the Android SDK itself):

## 1. Play Console account (one-time, $25)

https://play.google.com/console → register as a developer.
**News apps note:** Play's News policy requires a working website with
publisher contact info — `/about.html` covers this
(hello@gplusindianews.com). Be ready to declare the app as a news app in
the questionnaire.

## 2. Build the app bundle with Bubblewrap

```bash
npm i -g @bubblewrap/cli
cd <repo-root>
bubblewrap init --manifest https://gplusindianews.vercel.app/manifest.webmanifest
# It reads twa-manifest.json; accept the defaults (packageId com.gplusindianews.app).
# When asked to create a signing key, say yes and SAVE the keystore + passwords —
# losing them means you can never update the app.
bubblewrap build
```

Output: `app-release-bundle.aab` (upload this) and a signed APK for local
testing (`adb install app-release-signed.apk`).

## 3. Create the app in Play Console

Create app → name **G Plus India News** → App (not game) → Free.
Upload the `.aab` under **Testing → Internal testing** first.
Accept **Play App Signing** when prompted (default).

## 4. Digital Asset Links — removes the browser bar

Without this the app opens with a Chrome URL bar on top.

1. Play Console → **Test and release → Setup → App signing** → copy the
   **SHA-256 certificate fingerprint** (the *App signing key* one).
2. Edit `g+-india-news/public/.well-known/assetlinks.json` in this repo:
   replace `REPLACE_WITH_PLAY_APP_SIGNING_SHA256_FINGERPRINT` with that value
   (colon-separated hex, exactly as shown).
3. Commit to main → Vercel redeploys → verify
   https://gplusindianews.vercel.app/.well-known/assetlinks.json serves it.
4. Reinstall the internal-testing build — the URL bar should be gone.

## 5. Store listing (all required before review)

- **App icon:** 512×512 PNG → use `g+-india-news/public/icons/icon-512.png`
- **Feature graphic:** 1024×500 PNG (make one from the logo/brand)
- **Screenshots:** at least 2 phone screenshots (open the live app, screenshot
  the feed and portal)
- **Short description** (≤80 chars), e.g.
  `Hyperlocal district video news from across India.`
- **Full description**, e.g. lead with "Sach Ka Saamna, Sach Ke Sath" and what
  the app does
- **Privacy policy URL** — REQUIRED. Already live:
  `https://gplusindianews.vercel.app/privacy.html` (About/Contact:
  `/about.html`, Terms: `/terms.html`), with hello@gplusindianews.com as the
  public contact — make sure that inbox actually receives mail before review.
- **Data safety form** — declare: account identifiers (name, email, photo),
  approximate location (district detection), user content (videos, comments).
  Collected, not sold; encrypted in transit.
- **Content rating questionnaire** — it's user-generated news content; answer
  the UGC section honestly (the app has moderation, reporting and blocking of
  content via the moderation queue).
- **Target audience:** 18+ (or 13+; news + UGC — do NOT include children)

## 6. Review & rollout

Internal testing → test on a real phone → promote to **Production** →
**Send for review**. First review typically takes a few days to ~2 weeks for
a new developer account. Rejections almost always cite: missing privacy
policy, incomplete data safety form, or the news-publisher requirements —
all covered above.

## Updating the app later

Web changes: just deploy to Vercel — the TWA shows them immediately.
Only bump `appVersionCode`/`appVersionName` in `twa-manifest.json` and run
`bubblewrap update && bubblewrap build` when you change the *wrapper itself*
(icon, name, package, start URL, or the domain).

## If the domain ever changes

The TWA is bound to `gplusindianews.vercel.app`. Moving to a custom domain
means updating `twa-manifest.json` (host, urls), rebuilding the AAB, and
serving `assetlinks.json` on the new domain.
