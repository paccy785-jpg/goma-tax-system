# Public receipt page — https://goma-recus.vercel.app

What the QR code printed on every receipt opens: a page showing that one
receipt, so anyone holding the paper can check it is genuine.

- Link: `https://goma-recus.vercel.app/r/<token>` (DPRNK) or
  `…/r/<token>?db=dgi` (DGI). The token is 128 random bits, created the first
  time a receipt is shown (`src/services/publicReceiptService.ts`).
- The page reads `publicReceipts/<token>` with Firestore's REST API. The rules
  (`firestore.rules`, `firestore.dgi.rules`) allow reading one page by its
  token and never listing them.
- Plain TypeScript, no framework (about 15 KB). Static files only: no server
  functions, so it uses none of the Vercel plan's compute.

## Redeploy (Vercel project `goma-recus`)

```bash
npx vite build -c receipt-page/vite.config.ts
npx vercel deploy receipt-page/dist --prod
```

`public/vercel.json` (copied into `dist/` by the build) sends `/r/<token>` to
the page and sets its headers.
