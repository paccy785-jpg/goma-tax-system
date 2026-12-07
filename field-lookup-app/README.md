# DPRNK Taxpayer Lookup (Android)

The web app's **Field Agents → Taxpayer lookup** subtab as an Android app for
field agents: search a taxpayer by name or NIF, open their declaration
documents and their payment history, view and print receipts.

**DPRNK only.** The app reads the DPRNK database (`goma-tax-system`), never the
DGI one.

## Always in step with the web app

- **Same data, live.** The app reads the DPRNK database through Firebase's web
  SDK with live listeners, exactly like the web app: a taxpayer registered, a
  declaration filed or a payment confirmed in the web app appears in the app as
  it happens. The last data seen stays readable offline.
- **Same code.** The screens are the web app's own code — `src/fieldApp`
  mounts `src/components/fieldAgents/FieldTaxpayerLookup.tsx`, the same
  component as the subtab, with the same sign-in, account checks and role
  permissions (Settings → role permissions → *Field Agents*).
- **Rebuilt on every change.** GitHub Actions
  (`.github/workflows/build-field-lookup-apk.yml`) rebuilds the app whenever
  `src/` or this folder changes on `main`, and publishes it as the release
  **field-lookup-latest** (`DPRNK-Taxpayer-Lookup.apk`). Install the new build
  over the old one; the sign-in is kept.

## How it is made

| Part | Where |
|---|---|
| Screens (React) | `src/fieldApp/` — sign-in, access checks, header, the lookup |
| Web build | `field-lookup-app/web/` → `app/src/main/assets/www/` (not committed) |
| Android app | `app/` — a WebView serving the build from `https://appassets.androidplatform.net` |
| Printing | `src/utils/nativePrint.ts` ↔ `MainActivity.print()` — Android's print screen (printer or Save as PDF) |

Build locally (JDK 17, Android SDK 34, Gradle 8.7+):

```
npx vite build -c field-lookup-app/web/vite.config.ts
cd field-lookup-app && gradle assembleDebug
```

## Signing

If the repository has the secrets `FIELD_APP_KEYSTORE` (base64 of a keystore),
`FIELD_APP_KEYSTORE_PASSWORD`, `FIELD_APP_KEY_ALIAS` and
`FIELD_APP_KEY_PASSWORD`, every build is signed with that key, so each new
build installs over the previous one. Without them each build gets its own
debug key, and the old app must be uninstalled before installing a new one.

## Set up on a phone

1. Install `DPRNK-Taxpayer-Lookup.apk` (allow installing from this source).
2. Open **DPRNK Lookup** with internet and sign in with a DPRNK officer
   account whose role has *Field Agents*.
3. Needs a recent *Android System WebView* (Play Store); the app says so if
   the phone's is too old.
