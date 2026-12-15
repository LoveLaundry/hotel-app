import assert from 'node:assert/strict'
import test from 'node:test'

// Minimal localStorage stand-in; session.ts touches nothing else.
const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
}

const {
  clearSession,
  clearToken,
  expiresAtFromToken,
  getToken,
  isSessionExpired,
  readSession,
  readToken,
  sessionScope,
  writeSession,
  writeToken,
} = await import('../src/session')

function fakeJwt(expSeconds: number): string {
  const payload = Buffer.from(JSON.stringify({ exp: expSeconds })).toString('base64url')
  return `h.${payload}.s`
}

test('writeSession stores no token — only the non-secret envelope', () => {
  clearSession()
  const session = writeSession({
    user: { name: 'Front Desk', role: 'HOTEL_MANAGER', clientName: 'Cinnamon' },
    expiresAt: 1_800_000_000_000,
  })
  assert.ok(session.sid)
  const raw = store.get('ll_hotel_session') ?? ''
  assert.equal(raw.includes('token'), false)
  assert.deepEqual(JSON.parse(raw).user.clientName, 'Cinnamon')
})

test('a legacy session carrying a JWT is migrated: token dropped, expiry kept', () => {
  clearSession()
  const expMs = 1_800_000_000_000
  const legacy = {
    token: fakeJwt(expMs / 1000),
    user: { name: 'Old', role: 'HOTEL_STAFF' },
  }
  store.set('ll_hotel_session', JSON.stringify(legacy))

  const session = readSession()
  assert.ok(session)
  assert.equal(session!.expiresAt, expMs)
  assert.equal(session!.user.name, 'Old')
  // The stored copy no longer contains the credential.
  assert.equal((store.get('ll_hotel_session') ?? '').includes('"token"'), false)
})

test('the access token is namespaced, readable, and cleared with the session', () => {
  clearSession()
  writeToken('jwt-1')
  assert.equal(readToken(), 'jwt-1')
  assert.equal(getToken(), 'jwt-1')

  // The session envelope never carries the credential.
  writeSession({ user: { name: 'A', role: 'r' }, expiresAt: null })
  assert.equal((store.get('ll_hotel_session') ?? '').includes('jwt-1'), false)

  clearSession()
  assert.equal(readToken(), null)

  // Sign-out keeps the token until its logout request has been sent.
  writeToken('jwt-2')
  clearSession({ keepToken: true })
  assert.equal(readToken(), 'jwt-2')
  clearToken()
  assert.equal(readToken(), null)
})

test('expiresAtFromToken decodes exp and tolerates garbage', () => {
  assert.equal(expiresAtFromToken(fakeJwt(1_800_000_000)), 1_800_000_000_000)
  assert.equal(expiresAtFromToken('not-a-jwt'), null)
  assert.equal(expiresAtFromToken(null), null)
})

test('isSessionExpired only fires on a known past expiry', () => {
  assert.equal(isSessionExpired({ sid: 's', user: { name: 'x', role: 'r' }, expiresAt: Date.now() - 1 }), true)
  assert.equal(isSessionExpired({ sid: 's', user: { name: 'x', role: 'r' }, expiresAt: Date.now() + 60_000 }), false)
  assert.equal(isSessionExpired({ sid: 's', user: { name: 'x', role: 'r' }, expiresAt: null }), false)
  assert.equal(isSessionExpired(null), false)
})

test('sessionScope is stable per login and anonymous when signed out', () => {
  clearSession()
  assert.equal(sessionScope(), 'anonymous')
  const first = writeSession({ user: { name: 'A', role: 'r' }, expiresAt: null })
  assert.equal(sessionScope(), first.sid)
  // Refresh-style rewrite keeps the same sid.
  writeSession({ ...readSession()!, expiresAt: 123 })
  assert.equal(sessionScope(), first.sid)
  clearSession()
})
