# Accounts and cloud progress: hosted setup checklist

For the owner. You create every account, key and secret here. Paste the values straight into Vercel
and the provider consoles, never into chat or a file in the repository. Set up **staging first**.
Production stays closed in code (`VERCEL_ENV=production` answers 503) until staging passes and a
separate PR lifts that gate.

Placeholders:
- `<S>` is the staging host, for example `carve-game-git-staging-<team>.vercel.app`.
- `<D>` is the final production domain. It is compiled into the store builds, so choose it before the first store build that includes sign-in.
- `<TEAMID>` is your Apple Team ID.

Steps 1–5 are done once for staging (with `<S>`) and again for production (with `<D>`). Each
environment gets its own Supabase project, Apple Services ID, Google OAuth client and session secret.

## 1. Supabase (database)
1. Create a project, for example `carve-staging`. A Canadian region suits the BC soft launch.
2. **SQL Editor**: paste the whole of [`server/sync-schema.sql`](../server/sync-schema.sql) and run it. Re-running it later is safe.
3. **Connect → Transaction pooler**: copy the connection string (port `6543`). Supabase recommends this mode for serverless functions. The server uses no named prepared statements and only transaction-scoped locks, which both work in this mode.
4. Leave the `carve_shared_v1` schema out of the Data API's exposed schemas. The game never talks to Supabase directly.

## 2. Apple (Sign in with Apple)
In the Apple Developer portal, under Certificates, Identifiers & Profiles:
1. **App ID** `com.zengks.carve`: enable **Sign in with Apple** and **Associated Domains**.
2. **Services ID**, for example `com.zengks.carve.staging`: enable Sign in with Apple, then Configure:
   - Primary App ID: `com.zengks.carve`
   - Domains: `<S>`
   - Return URLs (both): `https://<S>/api/native-broker/callback/apple` for the apps and `https://<S>/api/account/callback/apple` for the web game
3. **Keys**: create a key with Sign in with Apple, linked to that App ID. Download the `.p8` file (Apple lets you download it only once) and note the **Key ID**.
4. Note your **Team ID** (Membership details).

## 3. Google (Sign in with Google)
In Google Cloud Console:
1. Create a project. Set up the **OAuth consent screen**: app name CARVE, a support email, scopes `openid` and `email`. Publish it so any Google account can sign in.
2. **Credentials → Create OAuth client ID → Web application**.
   - Authorized redirect URIs (both): `https://<S>/api/native-broker/callback/google` for the apps and `https://<S>/api/account/callback/google` for the web game
   - Google says changes can take 5 minutes to a few hours to take effect.
3. Note the **client ID** and **client secret**.

## 4. Android signing fingerprint
Play Console → your app → **App integrity** (app signing section; menu names change over time): copy the **SHA-256** of the
app signing key. Add the upload key's SHA-256 too if sideloaded test builds must sign in.

## 4b. Native app builds (no secrets)
1. Xcode needs nothing new beyond step 2.1. Automatic signing for `com.zengks.carve` picks up Associated Domains once it's enabled on the App ID. If Xcode asks to regenerate the provisioning profile, let it.
2. Tell us `<S>` (later `<D>`) and your Team ID. Neither is a secret. We build staging apps that use `https://<S>` with the client aliases `carve-staging-ios-v1` and `carve-staging-android-v1`, and the entitlement `webcredentials:<S>` plus `applinks:<S>`. Store builds use `<D>`, `carve-ios-v1` and `carve-android-v1`.
3. Sign-in appears only on iOS 17.4 and later. Older iPhones keep guest play with local progress.
4. Android needs nothing beyond step 4. If a test build signs with a key other than Play's app signing key, add that key's SHA-256 to `CARVE_ANDROID_CERT_SHA256`.

Step 7 is where we check that Apple and Android accept the association files. Native covers the iOS simulator and the Android emulator; physical-device checks stay the owner's.

## 5. Vercel environment variables
Project → Settings → Environment Variables. For staging, scope them to **Preview** and the `staging`
branch. Mark the secrets **Sensitive**.

| Variable | Value |
| --- | --- |
| `CARVE_SHARED_DATABASE_URL` | the Supabase transaction pooler string (step 1) |
| `CARVE_APP_ORIGIN` | `https://<S>` (no trailing slash) |
| `CARVE_SESSION_SECRET` | output of `openssl rand -hex 32`, different per environment. Rotating it signs every install out. |
| `CARVE_NATIVE_CLIENTS` | `{"carve-staging-ios-v1":{"redirect_uri":"https://<S>/native/return/ios","broker_url":"https://<S>/native/authorize"},"carve-staging-android-v1":{"redirect_uri":"https://<S>/native/return/android","broker_url":"https://<S>/native/authorize"}}`. Production uses `carve-ios-v1` and `carve-android-v1`. |
| `CARVE_GOOGLE_CLIENT_ID`, `CARVE_GOOGLE_CLIENT_SECRET` | step 3 |
| `CARVE_APPLE_SERVICE_ID` | the Services ID (step 2.2) |
| `CARVE_APPLE_TEAM_ID`, `CARVE_APPLE_KEY_ID` | step 2 |
| `CARVE_APPLE_PRIVATE_KEY` | the full `.p8` contents |
| `CARVE_APPLE_APP_IDS` | `<TEAMID>.com.zengks.carve` |
| `CARVE_ANDROID_PACKAGE` | `com.zengks.carve` |
| `CARVE_ANDROID_CERT_SHA256` | step 4, comma-separated if more than one |

Never set `CARVE_SYNC_DEV_AUTH` on Vercel. Vercel deployments ignore it anyway.

## 6. Make staging reachable
Apple's CDN fetches `https://<S>/.well-known/apple-app-site-association`, Android fetches
`/.well-known/assetlinks.json`, and the providers redirect the browser to the callbacks, all without
signing in to Vercel. The staging host must therefore be publicly reachable. Check Vercel **Deployment Protection**
for that branch or domain. I have not verified which Vercel protection setting covers a branch URL, so
confirm in the dashboard that the URLs below load in a private browser window.

## 7. Tell us, and we verify staging
Once the variables are set and a `staging` deployment has run, say so. Without needing any secret, we check:
- `https://<S>/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` return JSON with no redirect;
- Apple and Google sign-in, linking, refresh and deletion on iOS 17.4+ and Android builds pointed at `<S>`;
- progress syncing between two devices.

Only then does a PR repeat steps 1–5 for `<D>` and lift the production gate.
