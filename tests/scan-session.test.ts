import assert from 'node:assert/strict'
import test from 'node:test'

import {
  canSubmit,
  createScanSession,
  readyCodes,
  recordScan,
  removeScanEntry,
  retryableCodes,
  SCAN_MODES,
  scanCounts,
  scanSubmitPayload,
  settleScanLookup,
  updateScanEntry,
  withScanReference,
  type ScanSessionState,
} from '../src/features/linens/scan-session'

const FIRST = 'BSG-A0001XL'
const SECOND = 'BSG-A0002XT'

function session(): ScanSessionState {
  return createScanSession('outbound', 1000)
}

test('creates a session with the selected mode and no entries', () => {
  const state = session()
  assert.equal(state.mode, 'outbound')
  assert.equal(state.startedAt, 1000)
  assert.deepEqual(state.entries, [])
  assert.deepEqual(scanCounts(state), {
    total: 0,
    checking: 0,
    ready: 0,
    saving: 0,
    saved: 0,
    failed: 0,
    skipped: 0,
  })
  assert.equal(canSubmit(state), false)
})

test('queues valid codes newest-first and deduplicates repeats', () => {
  let state = session()
  const first = recordScan(state, FIRST, 1010)
  assert.equal(first.outcome, 'added')
  assert.equal(first.entry?.state, 'checking')
  state = first.session

  const second = recordScan(state, ` ${SECOND.toLowerCase()} `, 1020)
  assert.equal(second.outcome, 'added')
  state = second.session
  assert.deepEqual(state.entries.map((entry) => entry.code), [SECOND, FIRST])

  const repeat = recordScan(state, `https://ll.example/scan?code=${FIRST}`, 1030)
  assert.equal(repeat.outcome, 'duplicate')
  assert.equal(repeat.entry?.code, FIRST)
  // The session is returned untouched: no duplicate row is created.
  assert.equal(repeat.session.entries.length, 2)
})

test('records unreadable reads without calling the server', () => {
  let state = session()
  const bad = recordScan(state, 'Cafe WiFi guest network', 1040)
  assert.equal(bad.outcome, 'unreadable')
  state = bad.session
  assert.equal(state.entries.length, 1)
  assert.equal(state.entries[0].state, 'unreadable')
  assert.equal(scanCounts(state).skipped, 1)

  // The same bad read is not queued twice.
  const again = recordScan(state, 'Cafe WiFi guest network', 1050)
  assert.equal(again.outcome, 'duplicate')
  assert.equal(again.session.entries.length, 1)
})

test('counts each lifecycle state and ready/failed submissions', () => {
  let state = session()
  state = recordScan(state, FIRST, 1060).session
  state = recordScan(state, SECOND, 1061).session
  state = recordScan(state, 'not a tag', 1062).session
  state = recordScan(state, 'LL-0001', 1063).session

  state = updateScanEntry(state, FIRST, { state: 'ready' })
  state = updateScanEntry(state, SECOND, { state: 'failed' })
  state = updateScanEntry(state, 'LL-0001', { state: 'saved' })

  const counts = scanCounts(state)
  assert.deepEqual(counts, {
    total: 4,
    checking: 0,
    ready: 1,
    saving: 0,
    saved: 1,
    failed: 1,
    skipped: 1,
  })
  assert.deepEqual(readyCodes(state), [FIRST])
  assert.deepEqual(retryableCodes(state), [SECOND])
  assert.equal(canSubmit(state), true)
})

test('cannot submit while a lookup is still checking', () => {
  let state = session()
  state = recordScan(state, FIRST, 1070).session
  state = recordScan(state, SECOND, 1071).session
  state = updateScanEntry(state, FIRST, { state: 'ready' })

  assert.equal(scanCounts(state).checking, 1)
  assert.equal(canSubmit(state), false)
})

test('a batch mid-save reports no attention for saving or checking rows', () => {
  let state = session()
  state = recordScan(state, FIRST, 1100).session
  state = recordScan(state, SECOND, 1101).session
  state = updateScanEntry(state, FIRST, { state: 'saving' })
  // SECOND is still checking its lookup.

  const counts = scanCounts(state)
  assert.equal(counts.saving, 1)
  assert.equal(counts.checking, 1)
  assert.equal(counts.failed, 0)
  assert.equal(counts.skipped, 0)
  assert.equal(counts.failed + counts.skipped, 0)
})

test('a finished batch with one failed row reports one attention', () => {
  let state = session()
  state = recordScan(state, FIRST, 1110).session
  state = recordScan(state, SECOND, 1111).session
  state = updateScanEntry(state, FIRST, { state: 'saved' })
  state = updateScanEntry(state, SECOND, { state: 'failed', message: 'Server error' })

  const counts = scanCounts(state)
  assert.equal(counts.saving, 0)
  assert.equal(counts.failed, 1)
  assert.equal(counts.failed + counts.skipped, 1)
})

test('an unreadable row still needs attention', () => {
  let state = session()
  state = recordScan(state, 'Cafe WiFi guest network', 1120).session

  const counts = scanCounts(state)
  assert.equal(counts.skipped, 1)
  assert.equal(counts.failed + counts.skipped, 1)
})

test('removes a queued entry', () => {
  let state = session()
  state = recordScan(state, FIRST, 1080).session
  state = recordScan(state, SECOND, 1081).session
  state = removeScanEntry(state, FIRST)

  assert.deepEqual(state.entries.map((entry) => entry.code), [SECOND])
})

test('a lookup answer for a removed entry is dropped', () => {
  let state = session()
  state = recordScan(state, FIRST, 1085).session
  state = removeScanEntry(state, FIRST)

  state = settleScanLookup(state, FIRST, 1085, { state: 'error', message: 'late answer' })

  assert.deepEqual(state.entries, [])
})

test('a stale lookup cannot patch a rescan of the same tag', () => {
  let state = session()
  state = recordScan(state, FIRST, 1090).session
  // Removed and scanned again while the first lookup was still in flight.
  state = removeScanEntry(state, FIRST)
  state = recordScan(state, FIRST, 1091).session

  state = settleScanLookup(state, FIRST, 1090, { state: 'error', message: 'late answer' })
  assert.equal(state.entries[0].state, 'checking')

  // The answer for the current read still settles normally.
  state = settleScanLookup(state, FIRST, 1091, { state: 'ready' })
  assert.equal(state.entries[0].state, 'ready')
})

test('a lookup answer cannot overwrite a row that is already recorded', () => {
  let state = session()
  state = recordScan(state, FIRST, 1095).session
  state = updateScanEntry(state, FIRST, { state: 'saved', savedAt: 1096 })

  state = settleScanLookup(state, FIRST, 1095, { state: 'ready' })

  assert.equal(state.entries[0].state, 'saved')
  assert.equal(scanCounts(state).saved, 1)
})

test('exposes an outbound and inbound action for each mode', () => {
  assert.equal(SCAN_MODES.outbound.action, 'linen_out')
  assert.equal(SCAN_MODES.inbound.action, 'confirm_receipt')
})

test('keeps the plain scan payload when no reference is chosen', () => {
  const state = session()
  assert.equal(state.reference, null)
  assert.deepEqual(scanSubmitPayload(state), { action: 'linen_out' })
  assert.deepEqual(scanSubmitPayload(state, { notes: 'Front desk', location: 'Bay 2' }), {
    action: 'linen_out',
    notes: 'Front desk',
    location: 'Bay 2',
  })
})

test('repeats the gate pass reference on every outbound scan', () => {
  let state = session()
  state = withScanReference(state, { kind: 'gate_pass', id: 'gp-1', label: 'Gate pass GP-1' })

  assert.deepEqual(scanSubmitPayload(state), { action: 'linen_out', gate_pass_id: 'gp-1' })
  assert.deepEqual(scanSubmitPayload(state, { notes: 'Batch A' }), {
    action: 'linen_out',
    notes: 'Batch A',
    gate_pass_id: 'gp-1',
  })
})

test('repeats the delivery reference on every inbound scan and can clear it', () => {
  let state = createScanSession('inbound', 1000)
  state = withScanReference(state, { kind: 'delivery', id: 'dl-1', label: 'Delivery 2026-01-02' })

  assert.deepEqual(scanSubmitPayload(state), { action: 'confirm_receipt', delivery_id: 'dl-1' })

  state = withScanReference(state, null)
  assert.deepEqual(scanSubmitPayload(state), { action: 'confirm_receipt' })
})
