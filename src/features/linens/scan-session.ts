import type { Linen } from './model'
import { parseLinenTag } from './tag-parser'

export type ScanMode = 'outbound' | 'inbound'

export interface ScanModeConfig {
  action: 'linen_out' | 'confirm_receipt'
  title: string
  shortTitle: string
  description: string
  targetStatus: string
  targetLabel: string
}

export const SCAN_MODES: Record<ScanMode, ScanModeConfig> = {
  outbound: {
    action: 'linen_out',
    title: 'Sending linen to the laundry',
    shortTitle: 'Sent to laundry',
    description: 'Scan every piece leaving the hotel. The batch is recorded when you finish the session.',
    targetStatus: 'COLLECTED',
    targetLabel: 'Collected',
  },
  inbound: {
    action: 'confirm_receipt',
    title: 'Received linen from the laundry',
    shortTitle: 'Received from laundry',
    description: 'Scan every piece returned by the laundry. The batch is recorded when you finish the session.',
    targetStatus: 'AT_CLIENT',
    targetLabel: 'Back at hotel',
  },
}

export type ScanEntryState =
  | 'checking'
  | 'ready'
  | 'unreadable'
  | 'not_found'
  | 'error'
  | 'saving'
  | 'saved'
  | 'failed'

export interface ScanEntry {
  code: string
  raw: string
  state: ScanEntryState
  message?: string
  linen?: Linen
  scannedAt: number
  savedAt?: number
}

/** The operational document a scan session is attached to. */
export type ScanReferenceKind = 'gate_pass' | 'delivery'

export interface ScanReference {
  kind: ScanReferenceKind
  id: string
  /** Human-readable name shown in the session header. */
  label: string
}

export interface ScanSessionState {
  mode: ScanMode
  startedAt: number
  entries: ScanEntry[]
  reference: ScanReference | null
}

export interface ScanRecordResult {
  session: ScanSessionState
  outcome: 'added' | 'duplicate' | 'unreadable'
  entry?: ScanEntry
}

export interface ScanCounts {
  total: number
  /** Lookups still in flight. */
  checking: number
  ready: number
  /** Rows being written by the current submit. */
  saving: number
  saved: number
  failed: number
  /** Terminal rows that need attention: unreadable, not found or lookup error. */
  skipped: number
}

const MAX_BAD_READ = 32

export function createScanSession(mode: ScanMode, now = Date.now()): ScanSessionState {
  return { mode, startedAt: now, entries: [], reference: null }
}

/** Attach (or clear) the gate pass / delivery every scan of this session names. */
export function withScanReference(
  session: ScanSessionState,
  reference: ScanReference | null,
): ScanSessionState {
  return { ...session, reference }
}

/** Queue one raw read. Valid codes are added once; repeats are reported so the
 * operator can keep scanning without creating duplicate server writes. */
export function recordScan(session: ScanSessionState, raw: string, now = Date.now()): ScanRecordResult {
  const original = String(raw ?? '').replace(/\s+/g, ' ').trim()
  const code = parseLinenTag(original)

  if (!code) {
    const shown = original.slice(0, MAX_BAD_READ) || 'Empty read'
    const existing = session.entries.find(
      (entry) => entry.state === 'unreadable' && entry.code === shown,
    )
    if (existing) return { session, outcome: 'duplicate', entry: existing }
    const entry: ScanEntry = {
      code: shown,
      raw: shown,
      state: 'unreadable',
      message: 'Not a recognised linen tag.',
      scannedAt: now,
    }
    return {
      session: { ...session, entries: [entry, ...session.entries] },
      outcome: 'unreadable',
      entry,
    }
  }

  const existing = session.entries.find((entry) => entry.code === code)
  if (existing) return { session, outcome: 'duplicate', entry: existing }

  const entry: ScanEntry = { code, raw: original, state: 'checking', scannedAt: now }
  return {
    session: { ...session, entries: [entry, ...session.entries] },
    outcome: 'added',
    entry,
  }
}

export function updateScanEntry(
  session: ScanSessionState,
  code: string,
  patch: Partial<Omit<ScanEntry, 'code'>>,
): ScanSessionState {
  return {
    ...session,
    entries: session.entries.map((entry) =>
      entry.code === code ? { ...entry, ...patch } : entry,
    ),
  }
}

/** Apply one async lookup answer to the entry it was started for, and only to
 * that entry.
 *
 * A tag can be removed - or removed and scanned again - while its lookup is
 * still in flight. `scannedAt` identifies the queued read, so a late answer
 * for an older read can never overwrite the row that replaced it, nor a row
 * that has already moved on to saving/saved. */
export function settleScanLookup(
  session: ScanSessionState,
  code: string,
  scannedAt: number,
  patch: Partial<Omit<ScanEntry, 'code' | 'scannedAt'>>,
): ScanSessionState {
  return {
    ...session,
    entries: session.entries.map((entry) =>
      entry.code === code && entry.scannedAt === scannedAt && entry.state === 'checking'
        ? { ...entry, ...patch }
        : entry,
    ),
  }
}

export function removeScanEntry(session: ScanSessionState, code: string): ScanSessionState {
  return { ...session, entries: session.entries.filter((entry) => entry.code !== code) }
}

export function scanCounts(session: ScanSessionState): ScanCounts {
  const counts: ScanCounts = {
    total: session.entries.length,
    checking: 0,
    ready: 0,
    saving: 0,
    saved: 0,
    failed: 0,
    skipped: 0,
  }
  for (const entry of session.entries) {
    switch (entry.state) {
      // In-flight rows are not attention: they are simply not finished yet.
      case 'checking':
        counts.checking += 1
        break
      case 'saving':
        counts.saving += 1
        break
      case 'ready':
        counts.ready += 1
        break
      case 'saved':
        counts.saved += 1
        break
      case 'failed':
        counts.failed += 1
        break
      // Terminal problem rows stay in skipped so they remain attention.
      case 'unreadable':
      case 'not_found':
      case 'error':
        counts.skipped += 1
        break
    }
  }
  return counts
}

export function readyCodes(session: ScanSessionState): string[] {
  return session.entries
    .filter((entry) => entry.state === 'ready')
    .map((entry) => entry.code)
    .reverse()
}

export function retryableCodes(session: ScanSessionState): string[] {
  return session.entries
    .filter((entry) => entry.state === 'failed')
    .map((entry) => entry.code)
    .reverse()
}

export function canSubmit(session: ScanSessionState): boolean {
  const counts = scanCounts(session)
  return counts.ready > 0 && counts.checking === 0
}

export interface ScanSubmitFields {
  notes?: string
  location?: string
}

export interface ScanSubmitPayload extends ScanSubmitFields {
  action: ScanModeConfig['action']
  gate_pass_id?: string
  delivery_id?: string
}

/** Body for `POST /client-portal/linens/{code}/scan` for one session.
 *
 * The session's reference is repeated on every scan so the whole batch is
 * attached to the same gate pass / delivery. No reference means the payload is
 * exactly the plain custody scan it was before.
 */
export function scanSubmitPayload(
  session: ScanSessionState,
  fields: ScanSubmitFields = {},
): ScanSubmitPayload {
  const payload: ScanSubmitPayload = { action: SCAN_MODES[session.mode].action }
  if (fields.notes) payload.notes = fields.notes
  if (fields.location) payload.location = fields.location
  if (session.reference?.kind === 'gate_pass') payload.gate_pass_id = session.reference.id
  else if (session.reference?.kind === 'delivery') payload.delivery_id = session.reference.id
  return payload
}
