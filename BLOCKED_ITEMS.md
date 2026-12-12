# Blocked Items

## Phase 4, item 24 — httpOnly cookie session migration

**Status:** RESOLVED (2026-12-12).

user-service now sets an httpOnly `ll_session` cookie (SameSite=Lax, Secure on
HTTPS) on `/auth/login`, `/auth/bootstrap`, `/auth/refresh`,
`/client/auth/login`, `/client/auth/switch`, `/client/auth/refresh`, and clears
it on `/auth/logout` + `/client/auth/logout`. `get_current_user`,
`get_client_session` (user-service) and `get_current_user`, `get_current_client`
(bill-service) accept the cookie as a Bearer alternative via
`ll_common.auth.token_from_source`; Bearer still works for non-browser clients.

Both apps no longer store the JWT: `session.ts` keeps only `{ sid, user,
expiresAt }` (with one-time migration of legacy token sessions), the shared
`ll_web` client sends `withCredentials: true`, and sign-out calls the logout
endpoint. CSP remains in `nginx/default.conf` + `vercel.json` as defence in
depth.

**Deploy note:** cookie auth only works when the API is reached same-origin
(nginx `/api/user`, `/api/bills` proxies) or from an allowlisted CORS origin —
both already configured. `SESSION_COOKIE_SECURE=auto` handles http dev.
