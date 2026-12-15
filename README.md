# Hotel Desk

Your account with Love Laundry. Standalone app for hotel customers;
it talks to the existing services and owns no data of its own.

- **Deploy target:** hotel.lovelaundry.lk
- **Dev port:** 5175
- **Sign-in:** `POST /client/auth/login`
- **Session storage:** `ll_hotel_session` (envelope) and `ll_hotel_token` (access token, namespaced — never shared with another app)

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

## Testing the camera

Browsers only allow `getUserMedia()` on a **secure context** — HTTPS or
`localhost`. Opening the dev server from a phone at `http://192.168.x.x:5173`
does not count, so the permission prompt never appears and the scan screen
shows a "Camera cannot start on this address" notice.

- On the same machine: open `http://localhost:5173/scan` (or `127.0.0.1`).
- On an Android phone: `adb reverse tcp:5173 tcp:5173`, then open
  `http://localhost:5173/scan` on the phone.
- On any phone: serve the app over HTTPS (deploy it, or run a tunnel such as
  `cloudflared tunnel --url http://localhost:5173`).
- If the browser asked before and you chose **Block**, it will not ask again:
  use the padlock/site settings to set Camera back to **Allow**, then reload.

## Build-time environment

Public `VITE_*` variables are inlined at build time (see `.env.example`).

Which service owns which call:

| App calls | Service | Service origin | Service route prefix |
| --- | --- | --- | --- |
| `/client/auth/*` (`authApi`) | user-service | `https://love-laundry-user-service.vercel.app` | `/client/auth/...` |
| `/client-portal/*` (`dataApi`) | bill-service | `https://bill-service-puce.vercel.app` | `/client-portal/...` (no `/api/bills`) |
| linen identity / QR | bill-service | `https://bill-service-puce.vercel.app` | `/api/i/...` |

This follows the same convention as `quotations-ui`: the variables stay
unset in deployments and the relative proxy defaults are used. Absolute
service URLs also work, because the API client authenticates with the Bearer
token stored in `ll_hotel_token` (the same approach as `quotations-ui`), so a
response cookie is not required. The httpOnly `ll_session` cookie stays in
play as a second credential wherever the API is same-origin. The nginx config
and `vercel.json` rewrites forward the proxy paths to the services.

The linen identity links are public (no cookie), so
`VITE_IDENTITY_API_URL=https://bill-service-puce.vercel.app/api` may be used
when the QR/live links should name the service directly.

## Docker & VPS deployment

`Dockerfile`, `.dockerignore`, `docker-compose.yml` and `.env.example` are
provided. The nginx image proxies `/api/*` to the `bills-backend` and
`user-backend` containers on the shared `lovelaundry` Docker network.

```bash
docker compose up -d --build
```

The app binds `127.0.0.1:${HTTP_PORT:-8080}` → `80`; front it with a host
reverse proxy for TLS. `VITE_*` values are build-time — override them with
`docker compose build --build-arg VITE_...=...` or a `compose.override.yml`
on the server. GitHub Actions deploys on push to `main`:

- **Vercel** — when `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`
  secrets are configured.
- **Any VPS** (Hostinger, AWS EC2, ...) — when `VPS_HOST`, `VPS_USER` and
  `VPS_SSH_KEY` secrets are set (`VPS_PORT` optional, default 22). The
  workflow rsyncs the repository to `VPS_DEPLOY_PATH` (variable, default
  `/opt/<repo>`) and runs `docker compose up -d --build --wait`. The server
  needs Docker Engine + the Compose plugin.

---
BEYOND Software Creation by T.D Rasindu Dulshan Siriwardhana
