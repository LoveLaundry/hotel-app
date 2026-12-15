import assert from 'node:assert/strict'
import test from 'node:test'

import axios from 'axios'
import { dataApi, idempotentWrite } from '../src/api/client'
import { clearSession, writeToken } from '../src/session'

// Minimal localStorage stand-in for the token storage in session.ts.
const store = new Map<string, string>()
;(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
}

interface SentConfig {
  headers: Record<string, unknown>
  idempotencyKey?: string
}

const sent: SentConfig[] = []
let failNext = false

// Capture every outgoing request instead of hitting the network.
dataApi.defaults.adapter = async (config) => {
  sent.push({
    headers: config.headers as unknown as Record<string, unknown>,
    idempotencyKey: (config as { idempotencyKey?: string }).idempotencyKey,
  })
  if (failNext) {
    failNext = false
    const error = new axios.AxiosError('timeout', 'ECONNABORTED')
    error.config = config
    throw error
  }
  return {
    data: {},
    status: 200,
    statusText: 'OK',
    headers: {},
    config,
  }
}

const keyOf = (s: SentConfig) => s.headers['X-Idempotency-Key'] as string

test('each POST gets an idempotency key', async () => {
  sent.length = 0
  await dataApi.post('/anything', { a: 1 })
  assert.equal(typeof keyOf(sent[0]), 'string')
  assert.ok(keyOf(sent[0]).length > 0)
})

test('a retry after a failed POST reuses the same key', async () => {
  sent.length = 0
  failNext = true
  await assert.rejects(() => dataApi.post('/retry-me', { a: 1 }))
  await dataApi.post('/retry-me', { a: 1 }) // identical retry
  assert.equal(keyOf(sent[0]), keyOf(sent[1]))
})

test('an identical POST after success is a new logical action', async () => {
  sent.length = 0
  await dataApi.post('/repeat', { a: 1 })
  await dataApi.post('/repeat', { a: 1 })
  assert.notEqual(keyOf(sent[0]), keyOf(sent[1]))
})

test('a different payload is never deduped', async () => {
  sent.length = 0
  failNext = true
  await assert.rejects(() => dataApi.post('/vary', { a: 1 }))
  await dataApi.post('/vary', { a: 2 })
  assert.notEqual(keyOf(sent[0]), keyOf(sent[1]))
})

test('caller-supplied key via idempotentWrite is honoured on retries', async () => {
  sent.length = 0
  const config = idempotentWrite('my-stable-key')
  failNext = true
  await assert.rejects(() => dataApi.post('/stable', {}, config))
  await dataApi.post('/stable', {}, config)
  await dataApi.post('/stable', {}, config)
  for (const s of sent) assert.equal(keyOf(s), 'my-stable-key')
})

test('explicit X-Idempotency-Key header wins over generated key', async () => {
  sent.length = 0
  await dataApi.post('/header-key', {}, { headers: { 'X-Idempotency-Key': 'header-key-1' } })
  assert.equal(keyOf(sent[0]), 'header-key-1')
})

test('GET requests carry no idempotency key', async () => {
  sent.length = 0
  await dataApi.get('/read-only')
  assert.equal(sent[0].headers['X-Idempotency-Key'], undefined)
})

test('portal requests carry the stored Bearer token, other paths never do', async () => {
  sent.length = 0
  writeToken('hotel-token-1')
  await dataApi.get('/client-portal/linens/LL-0001')
  assert.equal(sent[0].headers['Authorization'], 'Bearer hotel-token-1')

  // A path outside the portal must never receive the hotel token.
  await dataApi.get('/today')
  assert.equal(sent[1].headers['Authorization'], undefined)

  // Cookies stay enabled as a second credential for same-origin APIs.
  assert.equal(dataApi.defaults.withCredentials, true)

  clearSession()
  await dataApi.get('/client-portal/linens/LL-0001')
  assert.equal(sent[2].headers['Authorization'], undefined)
})
