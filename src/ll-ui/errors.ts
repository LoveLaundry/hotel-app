/**
 * Shared error normalization for the LoveLaundry.LK web apps.
 *
 * Every app talks to FastAPI services that report failures as
 * ``{detail: string | object[]}``. This module reduces any thrown value to a
 * human-readable message and an HTTP status, so pages never render
 * "[object Object]" and never have to re-implement axios unwrapping.
 */
import axios from 'axios'

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function stringValue(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null || value === undefined) return ''
  return String(value)
}

/** HTTP status for an API error, when the server answered at all. */
export function errorStatus(error: unknown): number | undefined {
  return axios.isAxiosError(error) ? error.response?.status : undefined
}

/** Axios error code (ECONNABORTED, ERR_NETWORK, ...), when present. */
export function errorCode(error: unknown): string | undefined {
  return axios.isAxiosError(error) ? error.code : undefined
}

/**
 * Pull the server's `detail`/`message` out of an axios error. FastAPI
 * validation problems arrive as an array of objects; those are serialised
 * rather than rendered as "[object Object]".
 */
export function extractResponseMessage(error: unknown): string {
  const record = asRecord(error)
  const response = asRecord(record.response)
  const data = asRecord(response.data)
  const detail = data.detail ?? data.message
  if (typeof detail === 'string' && detail.trim()) return detail.trim()
  if (detail && typeof detail === 'object') {
    try {
      const serialized = JSON.stringify(detail)
      if (serialized && serialized !== '{}' && serialized !== '[]') return serialized
    } catch {
      /* fall through */
    }
  }
  const message = stringValue(record.message).trim()
  if (message && !/^axios/i.test(message)) return message
  return ''
}

export interface NormalizeOptions {
  /** Message for a 404. */
  notFound?: string
  /** Message for timeouts. */
  timeout?: string
  /** Message when the request never reached the server. */
  offline?: string
  /** Message for 401s. */
  unauthorized?: string
  /** Message for 403s. */
  forbidden?: string
  /** Message for 409s. */
  conflict?: string
  /** Fallback when nothing else applies. */
  fallback?: string
}

/**
 * Reduce any thrown value to a human-readable message.
 *
 * Status-aware: a 404 is not a 403 is not a dropped connection, and each gets
 * wording a hotel or shop operator can act on. The server's own `detail`
 * always wins when it is a non-empty string.
 */
export function normalizeError(error: unknown, options: NormalizeOptions = {}): string {
  const opts: Required<NormalizeOptions> = {
    notFound: 'The requested information is not available yet.',
    timeout: 'The server took too long to respond. Try again.',
    offline: 'Cannot reach the server. Check your connection.',
    unauthorized: 'Your session has ended. Sign in again to continue.',
    forbidden: 'This account does not have access to that action.',
    conflict: 'That selection conflicts with another record. Refresh and try again.',
    fallback: 'Something went wrong. Try again.',
    ...options,
  }

  if (typeof error === 'string' && error.trim()) return error.trim()

  const record = asRecord(error)
  const response = asRecord(record.response)
  const text = extractResponseMessage(error)
  const status = errorStatus(error)
  const code = errorCode(error)

  if (code === 'ECONNABORTED' || /timeout/i.test(text)) return opts.timeout
  if (status === 404) return opts.notFound
  if (status === 409) return text || opts.conflict
  if (status === 403) return text || opts.forbidden
  if (status === 401) return opts.unauthorized
  if (status) return text || `The request could not be completed (${status}). Try again.`
  if (!response) {
    if (text) return text
    return opts.offline
  }
  return text || opts.fallback
}
