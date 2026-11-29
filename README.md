# Lumo Edge

Live site: https://lumoedge.com

Mentor / student trading portal (licenses, EAs, MT5 bridge, chart scanner, commissions).

## Layout

- `api/` — Vercel serverless API (source of truth for server code)
- `api/_lib/serveApi.mjs` — single entry used by both `api/index.js` and `api/[...path].js`
- `api/_lib/handlers.mjs` — auth, approval, sessions, vault, images
- `assets/` — prebuilt frontend (Vite/React bundles; app source is not in this repo)
- `src/api/` — mirror of `api/` kept in sync so recovered patches cannot reintroduce Firebase

## Persistence (Supabase only)

App data (subscriptions, mentors, phone sessions, admin sessions, private images, recovery DB) is stored in **Supabase**. Legacy `firebaseRead` / `firebaseWrite` names are aliases that call `supabasePaths.mjs` — they do **not** contact Firebase RTDB.

### Required Vercel env vars

| Name | Purpose |
|------|---------|
| `SUPABASE_URL` (or `NEXT_PUBLIC_SUPABASE_URL`) | Project URL |
| `SUPABASE_PUBLISHABLE_KEY` (or `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`) | Publishable key |
| `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`) | Service role for Storage / private JSON |

Optional (feature-specific, not Firebase): `CHART_SCAN_API_KEY` / `openai`, `MT5_API_BASE`, email provider keys, `LUMO_DATA_TOKEN` (GitHub JSON backup only — not the live approval store).

Do **not** set `FIREBASE_*` / `VITE_FIREBASE_*` for app data. The bundled `firebaseDb-*.js` keeps `J()` disabled (`return false`) so the client does not open RTDB.

## Approval gate

- Mentors with role `pending` cannot log in (403).
- Subscribers need Super Admin payment verification (`paymentVerified`) before license activate / privileged sessions.
- Session GET/PUT runs `sessionGate.mjs` — unpaid or rejected rows cannot keep a license key via client merge.

## Tests

```bash
npm test
```
