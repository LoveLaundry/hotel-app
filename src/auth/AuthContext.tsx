import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import axios from 'axios'
import { authApi } from '../api/client'
import { appConfig } from '../config/app'
import {
  clearSession,
  clearSessionNotice,
  clearToken,
  expiresAtFromToken,
  isSessionExpired,
  readSession,
  rememberSessionNotice,
  writeSession,
  writeToken,
  type Session,
  type SessionUser,
} from '../session'
import { loadAssociations, switchLaundry as switchLaundryRequest, type Association } from './associations'
import {
  assertHotelClientType,
  assertHotelRole,
  clearFeatureCache,
  normalizeAssociation,
  rememberLaundry,
  STORAGE_KEYS,
  writeJson,
} from '../features/feature-pack/utils'

interface SignInInput {
  username: string
  password: string
  /** Required only when the same login exists in more than one laundry. */
  laundryId?: string
}

/** Raised when a login belongs to several laundries and one must be chosen. */
export class LaundryChoiceRequired extends Error {
  laundries: Association[]
  constructor(laundries: Association[]) {
    super('This login is registered with more than one laundry.')
    this.name = 'LaundryChoiceRequired'
    this.laundries = laundries
  }
}

interface AuthValue {
  session: Session | null
  user: SessionUser | null
  isAuthenticated: boolean
  laundries: Association[]
  associationsError: string | null
  reloadAssociations: () => void
  currentLaundry: string | undefined
  signIn: (input: SignInInput) => Promise<void>
  switchLaundry: (laundryId: string) => Promise<void>
  signOut: () => void
}

const AuthContext = createContext<AuthValue | null>(null)

/** Shape a staff `/auth/login` response. */
function staffUser(user: Record<string, unknown>): SessionUser {
  return {
    name: String(user.user_name ?? user.auth_id ?? 'Staff'),
    role: String(user.role_id ?? user.role ?? '').toUpperCase(),
    laundry: user.laundry_id ? String(user.laundry_id) : undefined,
  }
}

/** Shape a client `/client/auth/login` response. */
function clientUser(client: Record<string, unknown>): SessionUser {
  return {
    name: String(client.user_name ?? client.auth_id ?? 'Client'),
    // Only HOTEL_ADMIN / HOTEL_MANAGER may identify as a hotel account.
    role: assertHotelRole(client.role_id ?? client.role),
    laundry: client.laundry_id ? String(client.laundry_id) : undefined,
    clientName: client.client_name ? String(client.client_name) : undefined,
  }
}

/** Pull the laundry choices out of a 409 from the login endpoint. */
function laundryChoicesFrom(error: unknown): Association[] | null {
  if (!axios.isAxiosError(error)) return null
  if (error.response?.status !== 409) return null
  const detail = (error.response.data as { detail?: unknown } | undefined)?.detail
  if (!detail || typeof detail !== 'object') return null
  const payload = detail as { code?: string; laundries?: unknown }
  if (payload.code !== 'laundry_required' || !Array.isArray(payload.laundries)) return null
  // The multi-laundry 409 identifies the candidates only. Do not invent a
  // status or role for them; the sign-in request is the authority on access.
  return (payload.laundries as Record<string, unknown>[]).map(normalizeAssociation)
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(() => {
    const stored = readSession()
    if (stored && isSessionExpired(stored)) {
      clearSession()
      return null
    }
    return stored
  })
  const [laundries, setLaundries] = useState<Association[]>([])
  const [associationsError, setAssociationsError] = useState<string | null>(null)
  const [associationsAttempt, setAssociationsAttempt] = useState(0)

  const reloadAssociations = useCallback(() => setAssociationsAttempt((current) => current + 1), [])

  const signOut = useCallback(() => {
    // Best-effort: ask the API to clear the session too. The token stays
    // readable until that request has been sent, then it is dropped.
    // Local state is cleared regardless of the outcome.
    const path = appConfig.authKind === 'client' ? '/client/auth/logout' : '/auth/logout'
    const logout = authApi.post(path).catch(() => undefined)
    clearSession({ keepToken: true })
    void logout.finally(clearToken)
    clearFeatureCache()
    setSession(null)
    setLaundries([])
    setAssociationsError(null)
    window.dispatchEvent(new CustomEvent('ll_hotel:session', { detail: { expiresAt: undefined } }))
  }, [])

  // The global "exit safely" action owns navigation; auth only clears state.
  useEffect(() => {
    window.addEventListener('ll_hotel:force-signout', signOut)
    return () => window.removeEventListener('ll_hotel:force-signout', signOut)
  }, [signOut])

  const signIn = useCallback(async ({ username, password, laundryId }: SignInInput) => {
    assertHotelClientType(appConfig.clientType)
    const isClient = appConfig.authKind === 'client'
    const body = isClient
      ? {
          auth_id: username.trim(),
          password,
          // Sending the side keeps a shop login and a hotel login that share a
          // username from being treated as ambiguous with each other.
          client_type: appConfig.clientType,
          ...(laundryId ? { laundry_id: laundryId } : {}),
        }
      : { username: username.trim(), password }

    let data: Record<string, unknown>
    try {
      const response = await authApi.post(appConfig.loginPath, body)
      data = response.data as Record<string, unknown>
    } catch (caught) {
      const choices = laundryChoicesFrom(caught)
      if (choices) throw new LaundryChoiceRequired(choices)
      throw caught
    }

    const user = isClient
      ? clientUser(data.client as Record<string, unknown>)
      : staffUser(data.user as Record<string, unknown>)

    // A client session must never be stored without knowing which account it
    // is: every query is filtered by that name, so an empty one would silently
    // return nothing (or, worse, be trusted as a wildcard by a future endpoint).
    if (isClient && !user.clientName) {
      throw new Error('This account is not linked to a customer record. Contact your provider.')
    }

    // Persist the access token so the API client can send it as a Bearer
    // header (this is what keeps cross-origin service URLs working), then
    // prove the server accepts it before navigating.
    const accessToken = String(data.access_token ?? '')
    if (accessToken) writeToken(accessToken)
    try {
      await authApi.get(appConfig.statusPath)
    } catch (caught) {
      const statusCode = (caught as { response?: { status?: number } })?.response?.status
      if (statusCode === 401 || statusCode === 403) {
        clearSession()
        throw new Error(
          'The server accepted this sign-in but the session could not be confirmed. If this keeps happening, check the API URL and allow cookies for this site, then try again.',
        )
      }
      // A network blip should not reject valid credentials; the shell retries.
    }
    clearSessionNotice()

    // Only the decoded expiry is kept in the session envelope for the UI
    // countdown; the token itself lives under its own storage key.
    const next = { user, expiresAt: expiresAtFromToken(accessToken) }
    setSession(writeSession(next))
    rememberLaundry(user.laundry)
    writeJson(STORAGE_KEYS.lastSignIn, { at: new Date().toISOString(), name: user.name })
    window.dispatchEvent(new CustomEvent('ll_hotel:session', { detail: { expiresAt: next.expiresAt } }))
    window.dispatchEvent(
      new CustomEvent('ll_hotel:notification', {
        detail: { title: 'Signed in', body: `Hotel account for ${user.clientName ?? user.laundry ?? 'your property'}.` },
      }),
    )
  }, [])

  const switchLaundry = useCallback(async (laundryId: string) => {
    const next = await switchLaundryRequest(laundryId)
    clearFeatureCache()
    setSession(writeSession(next))
    rememberLaundry(next.user.laundry)
    window.dispatchEvent(new CustomEvent('ll_hotel:session', { detail: { expiresAt: next.expiresAt } }))
  }, [])

  // Which laundries this login can reach. Only clients can be associated with
  // more than one, so staff sessions skip the call entirely.
  useEffect(() => {
    if (!session || appConfig.authKind !== 'client') {
      setLaundries([])
      setAssociationsError(null)
      return
    }
    let cancelled = false
    setAssociationsError(null)
    loadAssociations()
      .then((items) => {
        if (!cancelled) setLaundries(items)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setLaundries([])
        setAssociationsError(
          error instanceof Error && error.message
            ? `Laundry list unavailable: ${error.message}`
            : 'Could not load the laundries for this account.',
        )
      })
    return () => {
      cancelled = true
    }
  }, [session?.sid, associationsAttempt])

  // Confirm the stored session is still valid server-side. A 401 clears it via
  // the interceptor; a 403 (suspended account) must also end the session.
  useEffect(() => {
    if (!session) return
    let cancelled = false
    authApi
      .get(appConfig.statusPath)
      .catch((error: unknown) => {
        const status = (error as { response?: { status?: number } })?.response?.status
        if (!cancelled && (status === 401 || status === 403)) {
          rememberSessionNotice(
            status === 403
              ? 'This account is no longer allowed to sign in. Contact your administrator.'
              : 'The session could not be confirmed by the server. Sign in again.',
          )
          signOut()
        }
      })
    return () => {
      cancelled = true
    }
    // Run once per login, not on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.sid])

  const value = useMemo<AuthValue>(
    () => ({
      session,
      user: session?.user ?? null,
      isAuthenticated: Boolean(session),
      laundries,
      associationsError,
      reloadAssociations,
      currentLaundry: session?.user?.laundry,
      signIn,
      switchLaundry,
      signOut,
    }),
    [session, laundries, associationsError, reloadAssociations, signIn, switchLaundry, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside AuthProvider')
  return context
}
