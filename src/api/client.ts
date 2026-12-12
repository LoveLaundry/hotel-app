import axios, { type AxiosRequestConfig } from 'axios'
import { clearSession, getToken } from '../session'
import { createIdempotencyKey, isSafePortalPath, normalizeError } from '../features/feature-pack/utils'

declare module 'axios' {
  interface AxiosRequestConfig {
    /**
     * Reuse this key across retries of the SAME logical write so the server
     * dedupes them. Honoured verbatim; without it the interceptor derives a
     * stable key from the request signature for the retry window.
     */
    idempotencyKey?: string
  }
}

/**
 * Pending-write registry: signature -> {key, at}.
 *
 * Axios clones the request config per call, so a key generated inside the
 * interceptor cannot be written back to the caller's object. Instead, a
 * failed POST keeps its key in this map: an identical retry inside the TTL
 * reuses it (the server sees one logical action), while a request that
 * succeeded frees its signature so a genuinely new identical POST gets a
 * fresh key. Entries also expire so a much-later identical write is never
 * swallowed by a stale key.
 */
const WRITE_KEY_TTL_MS = 60_000
const pendingWrites = new Map<string, { key: string; at: number }>()

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(record[k])}`).join(',')}}`
}

function writeSignature(config: AxiosRequestConfig): string | null {
  try {
    const method = (config.method ?? 'get').toLowerCase()
    const url = config.url ?? ''
    const params = canonical(config.params ?? {})
    const data = typeof config.data === 'string' ? config.data : canonical(config.data ?? null)
    return `${method}|${url}|${params}|${data}`
  } catch {
    return null
  }
}

function pendingKeyFor(signature: string | null): string | undefined {
  if (!signature) return undefined
  const pending = pendingWrites.get(signature)
  if (pending && Date.now() - pending.at < WRITE_KEY_TTL_MS) return pending.key
  return undefined
}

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
    // The key is generated ONCE per logical action: an explicit
    // X-Idempotency-Key header or config.idempotencyKey wins, and the chosen
    // key is written back onto the config so retries reusing that config
    // object send the same key instead of minting a new one per attempt.
    if (config.method === 'post') {
      const headers = config.headers as Record<string, unknown> | undefined
      const provided = config.idempotencyKey ?? headers?.['X-Idempotency-Key']
      const signature = writeSignature(config)
      let key = typeof provided === 'string' && provided.length > 0 ? provided : pendingKeyFor(signature)
      if (!key) {
        key = createIdempotencyKey()
        if (signature) {
          if (pendingWrites.size > 500) pendingWrites.clear()
          pendingWrites.set(signature, { key, at: Date.now() })
        }
      }
      config.idempotencyKey = key
      config.headers['X-Idempotency-Key'] = key
    }
    return config
  })

  instance.interceptors.response.use(
    (response) => {
      // The write succeeded: release its signature so the next identical
      // POST is a new logical action, not a deduped retry.
      const signature = writeSignature(response.config)
      if (signature) pendingWrites.delete(signature)
      return response
    },
    (error: unknown) => {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined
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

/**
 * Config for one logical write: pass the SAME object to every retry of that
 * write and the server sees one idempotent action. Generate a new one per
 * distinct action.
 */
export function idempotentWrite(key?: string): AxiosRequestConfig {
  return { idempotencyKey: key ?? createIdempotencyKey() }
}

/** HTTP status for an API error, when the server answered at all. */
export function errorStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined
}

export function errorMessage(error: unknown): string {
  return normalizeError(error)
}
