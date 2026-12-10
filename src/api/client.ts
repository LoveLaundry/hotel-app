import axios from 'axios'
import { clearSession, getToken, readSession, writeSession } from '../session'
import { createIdempotencyKey, isSafePortalPath, normalizeError } from '../features/feature-pack/utils'

/** Sign-in, session status, and hotel client auth. */
export const authApi = axios.create({
  // Same origin in production: nginx proxies /api/user to user-service.
  baseURL: import.meta.env.VITE_USER_API_URL ?? '/api/user',
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
})

/** Operational data (bills, gate passes, linens, ...). */
export const dataApi = axios.create({
  // Same origin in production: nginx proxies /api/bills to bill_service.
  baseURL: import.meta.env.VITE_BILL_API_URL ?? '/api/bills',
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
})

/**
 * Client tokens live 12h. A 401 on a data call usually just means the token
 * aged out mid-shift — refresh it once and retry before declaring the session
 * dead. Single-flight so parallel queries share one refresh request.
 */
let refreshInFlight: Promise<string | null> | null = null

function refreshClientToken(): Promise<string | null> {
  refreshInFlight ??= (async () => {
    try {
      const response = await authApi.post('/client/auth/refresh')
      const token = String((response.data as { access_token?: unknown })?.access_token ?? '')
      if (!token) return null
      const session = readSession()
      if (session) {
        writeSession({ ...session, token })
        window.dispatchEvent(new CustomEvent('ll_hotel:session', { detail: { token } }))
      }
      return token
    } catch {
      return null
    } finally {
      refreshInFlight = null
    }
  })()
  return refreshInFlight
}

for (const instance of [authApi, dataApi]) {
  instance.interceptors.request.use((config) => {
    const token = getToken()
    // A hotel token is only ever attached to this portal's own endpoints.
    // Laundry-app routes and /today must never receive it, even by accident.
    if (token && isSafePortalPath(config.url ?? '')) {
      config.headers.Authorization = `Bearer ${token}`
    } else {
      delete config.headers.Authorization
    }
    // Hotel writes are idempotent by design: a retry after a timeout must not
    // create a second association switch or duplicate any portal-side action.
    if (config.method === 'post') config.headers['X-Idempotency-Key'] = createIdempotencyKey()
    return config
  })

  instance.interceptors.response.use(
    (response) => response,
    async (error: unknown) => {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined
      const config = axios.isAxiosError(error) ? error.config : undefined
      const url = String(config?.url ?? '')

      // A 401 on the refresh call itself means the session is truly gone.
      if (status === 401 && config && !url.includes('/client/auth/refresh') && !(config as { __retried?: boolean }).__retried) {
        const token = await refreshClientToken()
        if (token) {
          ;(config as { __retried?: boolean }).__retried = true
          config.headers = config.headers ?? {}
          ;(config.headers as Record<string, string>).Authorization = `Bearer ${token}`
          return instance.request(config)
        }
      }

      // Only 401 means "this session is gone". A 403 means the account exists
      // but may not do this — dropping the session there would sign out a user
      // for opening a page they were never allowed to see.
      if (status === 401) {
        clearSession()
        window.dispatchEvent(new Event('ll_hotel:unauthorized'))
        if (!window.location.pathname.startsWith('/login')) {
          window.location.assign('/login')
        }
      }
      return Promise.reject(error)
    },
  )
}

/** HTTP status for an API error, when the server answered at all. */
export function errorStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined
}

export function errorMessage(error: unknown): string {
  return normalizeError(error)
}
