# Hotel Desk

Your account with Love Laundry. Standalone app for hotel customers;
it talks to the existing services and owns no data of its own.

- **Deploy target:** hotel.lovelaundry.lk
- **Dev port:** 5175
- **Sign-in:** `POST /client/auth/login`
- **Session storage:** `ll_hotel_session` (namespaced — never shared with another app)

## Current endpoints

- Auth: `POST /client/auth/login`, `GET /client/auth/status`, `GET /client/auth/laundries`, `POST /client/auth/switch`
- Overview: `GET /client-portal/summary`
- Gate passes: `GET /client-portal/gate-passes`
- Deliveries: `GET /client-portal/deliveries`
- Invoices: `GET /client-portal/bills`, `GET /client-portal/bills/{bill_id}`
- Optional identity links: `/i/{linen_id}` and `/i/{linen_id}/qr.svg` when `VITE_IDENTITY_API_URL` is configured

Unsupported capabilities are listed in `BACKEND_DEPENDENCIES.md`. Screen copy and error states never invent data for them.

## Rules this app must keep

1. The tenant comes from the JWT only, never from a URL, body or query string.
2. Money is computed by `bill_service`. This app never re-adds totals.
3. Nothing is written to a new collection. If the API cannot do it, the API is
   extended first.

## Run

```bash
npm install
npm run dev     # http://localhost:5175
npm run build   # tsc --noEmit && vite build
```

## Build-time environment

Public `VITE_*` variables are inlined at build time (see `.env.example`).
With no variables set the app uses the same-origin `/api/user` and
`/api/bills` paths, which the nginx config and `vercel.json` rewrites proxy
to the services — this is the correct production configuration. Set absolute
service URLs only for local development against remote backends, and update
the CSP `connect-src`/nginx allow-list if you do.
