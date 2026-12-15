import axios from 'axios'
import { clearSession, expiresAtFromToken, getToken, readSession, rememberSessionNotice, writeSession, writeToken } from '../session'
import { createApiClient, errorStatus, normalizeError } from '../ll_web'
import { createIdempotencyKey, isSafePortalPath } from '../features/feature-pack/utils'

export { idempotentWrite } from '../ll_web'
export { errorStatus }

/**
 * Client tokens live 12h. A 401 on a data call usually just means the token
 * aged out mid-shift — refresh it once and retry before declaring the session
 * dead. Single-flight so parallel queries share one refresh request.
 *
 * The refreshed JWT arrives in the response body AND as a fresh httpOnly
 * cookie. The body token is written to this app's token storage so the retry
 * (and later calls, including cross-origin ones) can authenticate with it.
 */
let refreshInFlight: Promise<boolean> | null = null

function refreshClientToken(): Promise<boolean> {
  refreshInFlight ??= (async () => {
    try {
      const response = await authApi.post('/client/auth/refresh')
      const token = String((response.data as { access_token?: unknown })?.access_token ?? '')
      if (!token) return false
      writeToken(token)
      const expiresAt = expiresAtFromToken(token)
      const session = readSession()
      if (session) {
        writeSession({ ...session, expiresAt })
        window.dispatchEvent(new CustomEvent('ll_hotel:session', { detail: { expiresAt } }))
      }
      return true
    } catch {
      return false
    } finally {
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

function tearDownSession() {
  clearSession()
  rememberSessionNotice('Your session ended. Sign in again to continue.')
  window.dispatchEvent(new Event('ll_hotel:unauthorized'))
  if (!window.location.pathname.startsWith('/login')) {
    window.location.assign('/login')
  }
}

/**
 * Session endpoints answer 401/403 as data ("wrong password", "no cookie"),
 * not as a verdict on the stored session. Tearing the session down on those
 * turned every failed sign-in into a reload of the sign-in page, which hid the
 * server's message; `/client/auth/status` is handled by AuthContext, which can
 * explain *why* it ended the session.
 */
function isLoginRequest(url: string): boolean {
  return url.includes('/client/auth/login') || url.endsWith('/auth/login')
}

function isStatusRequest(url: string): boolean {
  return url.includes('/client/auth/status') || url.endsWith('/auth/status')
}

// The shared client's built-in 401 handler is disabled here: this app retries
// once with a refreshed token first, and only tears the session down when the
// refresh itself fails. Registered after createApiClient so it sees the 401
// before any teardown runs.
const shared = {
  // Bearer token from this app's storage, attached only to portal paths.
  // withCredentials stays on so the httpOnly cookie also works wherever the
  // API is same-origin.
  getToken,
  isSafePath: isSafePortalPath,
  onUnauthorized: () => {},
  // Hotel writes are idempotent by design: a retry after a timeout must not
  // create a second association switch or duplicate any portal-side action.
  idempotency: true,
  makeIdempotencyKey: createIdempotencyKey,
  withCredentials: true,
} as const

/**
 * Sign-in, session status, and hotel client auth.
 *
 * Owner: user-service (`/client/auth/*` at
 * https://love-laundry-user-service.vercel.app). The default `/api/user` is
 * the same-origin proxy path; direct cross-origin calls are only usable when
 * the session cookie is configured for a shared parent domain.
 */
export const authApi = createApiClient(
  import.meta.env.VITE_USER_API_URL ?? '/api/user',
  { ...shared, config: { timeout: 10000 } },
)

/**
 * Operational data (bills, gate passes, linens, ...).
 *
 * Owner: bill-service (`/client-portal/*` at
 * https://bill-service-puce.vercel.app, served at the root with no
 * `/api/bills` prefix). The default `/api/bills` is the same-origin proxy
 * path kept for the host-only session cookie.
 */
export const dataApi = createApiClient(
  import.meta.env.VITE_BILL_URL ?? '/api/bills',
  { ...shared, config: { timeout: 15000 } },
)

for (const instance of [authApi, dataApi]) {
  instance.interceptors.response.use(
    (response) => response,
    async (error: unknown) => {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined
      const config = axios.isAxiosError(error) ? error.config : undefined
      const url = String(config?.url ?? '')

      // A rejected sign-in is an answer, not an expired session: hand it back
      // to the form so the server's message survives.
      if (status === 401 && isLoginRequest(url)) {
        return Promise.reject(error)
      }

      // A 401 on the refresh call itself means the session is truly gone.
      if (status === 401 && config && !url.includes('/client/auth/refresh') && !(config as { __retried?: boolean }).__retried) {
        const refreshed = await refreshClientToken()
        if (refreshed) {
          ;(config as { __retried?: boolean }).__retried = true
          // The rotated cookie is already in the jar; the retry needs no
          // Authorization header.
          return instance.request(config)
        }
      }

      // Only 401 means "this session is gone". A 403 means the account exists
      // but may not do this — dropping the session there would sign out a user
      // for opening a page they were never allowed to see. The status probe is
      // excluded too: AuthContext signs out from its own catch and can say why.
      if (status === 401 && !isStatusRequest(url)) {
        tearDownSession()
      }
      return Promise.reject(error)
    },
  )
}

export function errorMessage(error: unknown): string {
  return normalizeError(error)
}
