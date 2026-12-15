import { authApi } from '../api/client'
import { expiresAtFromToken, writeToken, type SessionDraft, type SessionUser } from '../session'
import { assertHotelRole, isHotelRole, normalizeAssociations } from '../features/feature-pack/utils'

/**
 * One laundry this login is registered with.
 *
 * `status` is per association, not per person: the same login can be active at
 * one laundry and suspended at another, so the UI must show the state of the
 * row rather than assuming they all match.
 */
export interface Association {
  laundry_id: string
  laundry_name: string
  client_name: string
  client_type: string
  role_id: string
  status: string
}

interface LaundriesResponse {
  current: string
  client_type: string
  count: number
  items: Association[]
}

export async function loadAssociations(): Promise<Association[]> {
  const { data } = await authApi.get<LaundriesResponse>('/client/auth/laundries')
  // Some deployments return null items, and some omit the per-association
  // role. Keep those rows: the switch endpoint decides whether they may be
  // used. Explicit non-hotel roles are filtered out because this bundle is the
  // hotel client only.
  return normalizeAssociations(data?.items).filter(
    (item) => item.client_type === 'HOTEL' && (!item.role_id || isHotelRole(item.role_id)),
  )
}

/**
 * Exchange the current session for one scoped to another laundry.
 *
 * The server returns a **new** token rather than widening the old one, so the
 * previous laundry stops being readable the moment the session is replaced.
 */
export async function switchLaundry(laundryId: string): Promise<SessionDraft> {
  const { data } = await authApi.post('/client/auth/switch', { laundry_id: laundryId })
  const client = (data?.client ?? {}) as Record<string, unknown>
  const user: SessionUser = {
    name: String(client.user_name ?? ''),
    role: assertHotelRole(client.role_id ?? client.role),
    laundry: client.laundry_id ? String(client.laundry_id) : undefined,
    clientName: client.client_name ? String(client.client_name) : undefined,
  }
  if (!user.clientName) {
    throw new Error('That laundry did not return a customer record.')
  }
  // The switch rotates the JWT: keep the new one for the Bearer header and
  // the cookie jar, and store only its expiry in the session envelope.
  const accessToken = String(data.access_token ?? '')
  if (accessToken) writeToken(accessToken)
  return { user, expiresAt: expiresAtFromToken(accessToken) }
}
