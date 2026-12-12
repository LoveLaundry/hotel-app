/**
 * Session storage for this app only.
 *
 * Each app uses its own key (`ll_hotel_session`) instead of the shared
 * `ll_token` used by the laundry app. If two apps are ever served from one
 * host, neither can read the other's session or hand a token to the wrong API.
 *
 * The access token itself is NEVER stored here: user-service issues it inside
 * an httpOnly `ll_session` cookie, so only the cookie jar (invisible to
 * page script) holds the credential. What remains in localStorage is the
 * non-secret session envelope — who is signed in, when the token expires,
 * and a per-login id used purely as a client cache scope.
 */
export interface SessionUser {
  name: string
  role: string
  laundry?: string
  /** Hotel name — only ever set for client sessions. */
  clientName?: string
}

export interface Session {
  /** Per-login id used as a cache/query scope. Not a credential. */
  sid: string
  user: SessionUser
  /** Access-token expiry (epoch ms) captured at issue time, or null. */
  expiresAt: number | null
}

/** A session before storage assigns its `sid`. */
export type SessionDraft = Omit<Session, 'sid'> & { sid?: string }

const KEY = 'll_hotel_session'

function newSid(): string {
  const c = globalThis.crypto as Crypto | undefined
  if (c?.randomUUID) return c.randomUUID()
  return `s-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

/** Decode the `exp` claim of a JWT into epoch ms. Never stores the token. */
export function expiresAtFromToken(token: string | null | undefined): number | null {
  if (!token) return null
  try {
    const payload = JSON.parse(atob(token.split('.')[1] ?? ''))
    return typeof payload?.exp === 'number' ? payload.exp * 1000 : null
  } catch {
    return null
  }
}

function normalize(parsed: Partial<Session> & { token?: string }): Session | null {
  if (!parsed?.user) return null
  // Legacy sessions stored the JWT itself. Migrate once: keep only the
  // decoded expiry and drop the credential from storage.
  const expiresAt =
    typeof parsed.expiresAt === 'number'
      ? parsed.expiresAt
      : expiresAtFromToken(parsed.token)
  return {
    sid: typeof parsed.sid === 'string' && parsed.sid ? parsed.sid : newSid(),
    user: parsed.user,
    expiresAt,
  }
}

export function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<Session> & { token?: string }
    const session = normalize(parsed)
    if (!session) return null
    // Persist the migration once so a legacy JWT does not linger in storage.
    if ('token' in parsed) writeSession(session)
    return session
  } catch {
    return null
  }
}

export function writeSession(session: SessionDraft): Session {
  const next: Session = {
    sid: session.sid || newSid(),
    user: session.user,
    expiresAt: session.expiresAt ?? null,
  }
  localStorage.setItem(KEY, JSON.stringify(next))
  return next
}

export function clearSession(): void {
  localStorage.removeItem(KEY)
}

/**
 * Why the last session ended, shown once on the sign-in screen. A bounced
 * sign-in is otherwise indistinguishable from a deliberate sign-out, so the
 * reason has to survive the hard navigation that teardown performs.
 *
 * Deliberately sessionStorage (per tab) and non-secret: it is a message, not
 * a credential.
 */
const NOTICE_KEY = 'll_hotel_session_notice'

export function rememberSessionNotice(message: string): void {
  try {
    sessionStorage.setItem(NOTICE_KEY, message)
  } catch {
    // Private mode or storage disabled: the notice is a convenience only.
  }
}

export function takeSessionNotice(): string | null {
  try {
    const message = sessionStorage.getItem(NOTICE_KEY)
    if (message) sessionStorage.removeItem(NOTICE_KEY)
    return message
  } catch {
    return null
  }
}

export function clearSessionNotice(): void {
  try {
    sessionStorage.removeItem(NOTICE_KEY)
  } catch {
    // ignore
  }
}

/**
 * Bearer-token provider for the shared API client. Always null now — the
 * credential lives in the httpOnly cookie — but kept so the client contract
 * (and any non-browser caller) stays unchanged.
 */
export function getToken(): string | null {
  return null
}

/** Stable per-login scope for client caches; changes only on sign-in. */
export function sessionScope(): string {
  return readSession()?.sid || 'anonymous'
}

/** True when the stored expiry has already passed. Null expiry → unknown,
 *  so the server (401) decides instead of the UI guessing. */
export function isSessionExpired(session: Session | null): boolean {
  return Boolean(session?.expiresAt && session.expiresAt <= Date.now())
}
