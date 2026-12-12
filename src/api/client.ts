import { clearSession, getToken } from '../session'
import { createApiClient, errorStatus, normalizeError } from '../ll_web'
import { createIdempotencyKey, isSafePortalPath } from '../features/feature-pack/utils'

export { idempotentWrite } from '../ll_web'
export { errorStatus }

function onUnauthorized() {
  clearSession()
  window.dispatchEvent(new Event('ll_hotel:unauthorized'))
  if (!window.location.pathname.startsWith('/login')) {
    window.location.assign('/login')
  }
}

const shared = {
  getToken,
  isSafePath: isSafePortalPath,
  onUnauthorized,
  // Hotel writes are idempotent by design: a retry after a timeout must not
  // create a second association switch or duplicate any portal-side action.
  idempotency: true,
  makeIdempotencyKey: createIdempotencyKey,
} as const

/** Sign-in, session status, and hotel client auth. */
export const authApi = createApiClient(
  // Same origin in production: nginx proxies /api/user to user-service.
  import.meta.env.VITE_USER_API_URL ?? '/api/user',
  { ...shared, config: { timeout: 10000 } },
)

/** Operational data (bills, gate passes, linens, ...). */
export const dataApi = createApiClient(
  // Same origin in production: nginx proxies /api/bills to bill_service.
  import.meta.env.VITE_BILL_API_URL ?? '/api/bills',
  { ...shared, config: { timeout: 15000 } },
)

export function errorMessage(error: unknown): string {
  return normalizeError(error)
}
