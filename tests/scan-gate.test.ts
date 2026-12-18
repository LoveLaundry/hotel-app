import assert from 'node:assert/strict'
import test from 'node:test'

import {
  INITIAL_SCAN_GATE,
  nextScanGate,
  RESCAN_COOLDOWN_MS,
} from '../src/features/linens/scan-gate'

const TAG = 'BSG-A0001XL'
const OTHER = 'BSG-A0002XT'

test('accepts the first read and starts the cooldown', () => {
  const decision = nextScanGate(INITIAL_SCAN_GATE, TAG, 1000)

  assert.equal(decision.accepted, TAG)
  assert.deepEqual(decision.state, { code: TAG, cooldownUntil: 1000 + RESCAN_COOLDOWN_MS })
})

test('a label held in front of the lens registers once, not once per cooldown', () => {
  // The decoder keeps reporting the same QR every ~500ms while it is held up.
  let state = INITIAL_SCAN_GATE
  const accepted: string[] = []
  for (let now = 0; now <= RESCAN_COOLDOWN_MS * 3; now += 500) {
    const decision = nextScanGate(state, TAG, now)
    state = decision.state
    if (decision.accepted) accepted.push(decision.accepted)
  }

  assert.deepEqual(accepted, [TAG])
})

test('a different label is accepted immediately', () => {
  let state = nextScanGate(INITIAL_SCAN_GATE, TAG, 0).state

  const decision = nextScanGate(state, OTHER, 100)
  state = decision.state

  assert.equal(decision.accepted, OTHER)
  assert.equal(state.code, OTHER)
})

test('the same label rescans after it has been out of view for the cooldown', () => {
  const state = nextScanGate(INITIAL_SCAN_GATE, TAG, 0).state

  // No reads arrive while the label is away, so the cooldown runs out.
  const decision = nextScanGate(state, TAG, RESCAN_COOLDOWN_MS)

  assert.equal(decision.accepted, TAG)
})

test('a missing read (no QR in frame) never registers and changes nothing', () => {
  const state = nextScanGate(INITIAL_SCAN_GATE, TAG, 0).state

  const decision = nextScanGate(state, null, 100)

  assert.equal(decision.accepted, null)
  assert.equal(decision.state, state)
})

test('the decision does not mutate the previous state', () => {
  const state = nextScanGate(INITIAL_SCAN_GATE, TAG, 0).state
  const before = { ...state }

  nextScanGate(state, TAG, 100)

  assert.deepEqual(state, before)
})
