/**
 * Shared axios client factory for the LoveLaundry.LK web apps.
 *
 * Every app gets the same request/response behaviour:
 *  - Bearer token attached only to paths the caller marks safe (a hotel token
 *    must never leak onto laundry-app routes by accident);
 *  - optional per-write idempotency keys that survive retries (a failed POST
 *    keeps its key inside a TTL window; a successful one frees it);
 *  - 401 → the app's own session teardown, nothing else (a 403 is a
 *    permission problem, not a logout).
 *
 * App-specific bits (token storage, offline adapters, response repair) stay
 * in each app — this module only owns the transport contract.
 */
import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios'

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

export interface ApiClientOptions {
  /** Bearer token provider; called per request. */
  getToken: () => string | null | undefined
  /** Paths that may receive the token. Default: every path. */
  isSafePath?: (url: string) => boolean
  /** Called once on a 401 so the app can clear its session. */
  onUnauthorized?: () => void
  /**
   * Attach X-Idempotency-Key to POSTs and dedupe retries by request
   * signature. Opt-in: only enable for APIs whose writes are safe to dedupe.
   */
  idempotency?: boolean
  /** Key generator; defaults to crypto.randomUUID. */
  makeIdempotencyKey?: () => string
  /** Extra request config (timeout, headers). */
  config?: AxiosRequestConfig
  /**
   * Send cookies cross-origin (needed when the session lives in an httpOnly
   * cookie, e.g. the hotel/shop portals). Default false — Bearer-token apps
   * should leave it off.
   */
  withCredentials?: boolean
}

const WRITE_KEY_TTL_MS = 60_000
const pendingWrites = new Map<string, { key: string; at: number }>()

function defaultKey(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c?.randomUUID) return c.randomUUID()
  return `key-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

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

/**
 * Config for one logical write: pass the SAME object to every retry of that
 * write and the server sees one idempotent action.
 */
export function idempotentWrite(key?: string): AxiosRequestConfig {
  return { idempotencyKey: key ?? defaultKey() }
}

export function createApiClient(baseURL: string, options: ApiClientOptions): AxiosInstance {
  const instance = axios.create({
    baseURL,
    timeout: 15000,
    headers: { 'Content-Type': 'application/json' },
    withCredentials: options.withCredentials ?? false,
    ...(options.config ?? {}),
  })
  const makeKey = options.makeIdempotencyKey ?? defaultKey
  const safePath = options.isSafePath ?? (() => true)

  instance.interceptors.request.use((config) => {
    const token = options.getToken()
    if (token && safePath(config.url ?? '')) {
      config.headers.Authorization = `Bearer ${token}`
    } else {
      delete config.headers.Authorization
    }

    if (options.idempotency && config.method === 'post') {
      const headers = config.headers as Record<string, unknown> | undefined
      const provided = config.idempotencyKey ?? headers?.['X-Idempotency-Key']
      const signature = writeSignature(config)
      let key = typeof provided === 'string' && provided.length > 0 ? provided : pendingKeyFor(signature)
      if (!key) {
        key = makeKey()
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
      const signature = writeSignature(response.config)
      if (signature) pendingWrites.delete(signature)
      return response
    },
    (error: unknown) => {
      const status = axios.isAxiosError(error) ? error.response?.status : undefined
      // Only 401 means "this session is gone". A 403 means the account
      // exists but may not do this.
      if (status === 401) options.onUnauthorized?.()
      return Promise.reject(error)
    },
  )

  return instance
}
