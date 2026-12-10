# DGI Taxpayer Lookup (Android)

The DGI portal's **Field Agents → Taxpayer lookup** subtab as an Android app
for field agents: search a taxpayer by name or NIF, open their declaration
documents (IPR, TVA, IBP, IBP-PE, ACOMPTE, SOLDE IBP-PE, IBP-MICRO) and their
payment history, view and print documents and IPR receipts.

The DGI counterpart of the DPRNK Taxpayer Lookup (`field-lookup-app`), built
the same way. Its own application id (`cd.dgi.fieldlookup`), so both apps can
be installed on the same phone.

**DGI only.** The app loads its page with `?portal=dgi`, so it reads the DGI
database (`goma-tax-system-dgi`), never the DPRNK one. Amounts are kept tax by
tax and currency by currency (the IPR in CDF and/or USD, the other taxes in
FC), as in the DGI portal.

## Always in step with the DGI portal

- **Same data, live.** The app reads the DGI database through Firebase's web
  SDK with live listeners, exactly like the portal: a taxpayer registered, a
  declaration filed, a payment filled in by the accountant or confirmed in the
  portal appears in the app as it happens. The last data seen stays readable
  offline.
- **Same code.** The screens are the web app's own code — `src/dgiFieldApp`
  mounts `src/components/fieldAgents/DgiFieldTaxpayerLookup.tsx`, the same
  component as the DGI portal's subtab, with the same sign-in, account checks
  and DGI role permissions (Settings → role permissions → *Field Agents*).
- **Rebuilt on every change.** GitHub Actions
  (`.github/workflows/build-dgi-field-lookup-apk.yml`) rebuilds the app
  whenever `src/` or this folder changes on `main`, and publishes it as the
  release **dgi-field-lookup-latest** (`DGI-Taxpayer-Lookup.apk`). Install the
  new build over the old one; the sign-in is kept.

## How it is made

| Part | Where |
|---|---|
| Screens (React) | `src/dgiFieldApp/` — sign-in, access checks, header, the lookup |
| Web build | `dgi-field-lookup-app/web/` → `app/src/main/assets/www/` (not committed) |
| Android app | `app/` — a WebView serving the build from `https://appassets.androidplatform.net/assets/www/index.html?portal=dgi` |
| Printing | `src/utils/nativePrint.ts` ↔ `MainActivity.print()` — Android's print screen (printer or Save as PDF) |

Build locally (JDK 17, Android SDK 34, Gradle 8.7+):

```
npx vite build -c dgi-field-lookup-app/web/vite.config.ts
cd dgi-field-lookup-app && gradle assembleDebug
```

## Signing

The same repository secrets as the DPRNK app: `FIELD_APP_KEYSTORE` (base64 of
a keystore), `FIELD_APP_KEYSTORE_PASSWORD`, `FIELD_APP_KEY_ALIAS` and
`FIELD_APP_KEY_PASSWORD`. With them every build is signed with that key, so
each new build installs over the previous one. Without them each build gets
its own debug key, and the old app must be uninstalled before installing a
new one.

## Set up on a phone

1. Install `DGI-Taxpayer-Lookup.apk` (allow installing from this source).
2. Open **DGI Lookup** with internet and sign in with a DGI officer account
   whose role has *Field Agents* on the DGI portal.
3. Needs a recent *Android System WebView* (Play Store); the app says so if
   the phone's is too old.
