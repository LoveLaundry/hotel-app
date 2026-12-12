# Blocked Items

## Phase 4, item 24 — httpOnly cookie session migration

**Status:** blocked — requires backend work.

The session token is stored in `localStorage` (`src/session.ts`). The auth
backends (user-service `account_auth` login/refresh, bill-service client-portal
token endpoints) return `access_token` in the JSON response body and never set
an httpOnly cookie, and none of the services accept cookie-based credentials.

Moving the session to httpOnly cookies requires, at minimum:

- user-service + bill-service: set `Set-Cookie` (httpOnly, Secure, SameSite)
  on login/refresh and accept the cookie in `get_current_user`.
- CORS `allow_credentials=True` with an exact origin allowlist on every service
  the apps call (already partially in place via `resolve_origins`).
- Frontend: stop reading the token from `localStorage`; rely on `credentials:
  'include'` / axios `withCredentials`.

**Mitigation already applied:** strict CSP (`script-src 'self'` + sha256 hash)
in `nginx/default.conf` and `vercel.json` headers for both apps.

**Needed to unblock:** a decision to implement cookie auth in user-service and
bill-service (cross-repo change), or acceptance of the documented XSS risk.
