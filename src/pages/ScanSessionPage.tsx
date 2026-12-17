import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  LoaderCircle,
  PackageCheck,
  PackageOpen,
  RefreshCw,
  ScanLine,
  Trash2,
} from 'lucide-react'
import { dataApi, errorMessage, errorStatus } from '../api/client'
import { formatDate, useQuery } from '../api/hooks'
import { TagCameraScanner } from '../components/TagCameraScanner'
import { LiveTag } from '../components/LiveTag'
import { Drawer } from '../features/feature-pack/components'
import { useFeatures } from '../features/feature-pack/context'
import { formatDateTime, formatNumber } from '../features/feature-pack/utils'
import {
  CUSTODY_META,
  custodyOf,
  type Linen,
  type LinenEvent,
} from '../features/linens/model'
import { MovementHistory } from '../features/linens/components/movement-history'
import { useCameraBlocker } from '../features/linens/use-camera-access'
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
  type ScanEntry,
  type ScanEntryState,
  type ScanMode,
  type ScanReference,
  type ScanSessionState,
} from '../features/linens/scan-session'
import { Notice, PageHeader, Panel, StatusChip } from '../ui/kit'

type Phase = 'idle' | 'active' | 'saving' | 'summary'

interface DetailState {
  linen: Linen | null
  events: LinenEvent[]
  loading: boolean
  error: string | null
}

const EMPTY_DETAIL: DetailState = { linen: null, events: [], loading: false, error: null }

const ENTRY_STATE: Record<ScanEntryState, { label: string; className: string }> = {
  checking: { label: 'Checking…', className: 'scan-chip--checking' },
  ready: { label: 'Ready', className: 'scan-chip--ready' },
  unreadable: { label: 'Not a tag', className: 'scan-chip--danger' },
  not_found: { label: 'Not found', className: 'scan-chip--danger' },
  error: { label: 'Lookup failed', className: 'scan-chip--danger' },
  saving: { label: 'Saving…', className: 'scan-chip--checking' },
  saved: { label: 'Recorded', className: 'scan-chip--saved' },
  failed: { label: 'Not recorded', className: 'scan-chip--danger' },
}

function entryTitle(entry: ScanEntry): string {
  if (!entry.linen) return entry.state === 'unreadable' ? entry.code : 'Linen tag'
  return entry.linen.item_type || entry.linen.category || 'Linen'
}

function entryMeta(entry: ScanEntry): string {
  if (!entry.linen) return ''
  return [entry.linen.size, entry.linen.color, entry.linen.department]
    .filter(Boolean)
    .join(' · ')
}

function scanError(caught: unknown): { state: ScanEntryState; message: string } {
  const status = errorStatus(caught)
  if (status === 404) {
    return { state: 'not_found', message: 'This tag is not registered for your hotel.' }
  }
  if (status === 400) {
    return { state: 'not_found', message: 'The linen service does not recognise this tag format.' }
  }
  return { state: 'error', message: errorMessage(caught) }
}

interface GatePassOption {
  id: string
  gate_pass_number: string
  receiving_date?: string | null
  status: string
}

interface GatePassList {
  total: number
  items: GatePassOption[]
}

interface DeliveryOption {
  id: string
  delivery_date?: string | null
  gate_pass_id?: string | null
  status: string
}

interface DeliveryList {
  total: number
  items: DeliveryOption[]
}

/** Same open states the gate pass list page treats as in progress. */
const OPEN_GATE_PASS_STATUSES = new Set([
  'RECEIVED',
  'PROCESSING',
  'READY_FOR_DELIVERY',
  'PARTIALLY_DELIVERED',
])

interface ReferencePickerProps {
  value: ScanReference | null
  onChange: (reference: ScanReference | null) => void
  disabled?: boolean
}

/** Outbound sessions can name the collection gate pass they are sending against. */
function GatePassPicker({ value, onChange, disabled }: ReferencePickerProps) {
  const { data } = useQuery<GatePassList>('/client-portal/gate-passes', { limit: 50 })
  const options = (data?.items ?? []).filter((gatePass) =>
    OPEN_GATE_PASS_STATUSES.has(String(gatePass.status || '').toUpperCase()),
  )
  return (
    <label htmlFor="session-gate-pass">
      Gate pass (collection) <span>Optional</span>
      <select
        id="session-gate-pass"
        className="field-input"
        value={value?.kind === 'gate_pass' ? value.id : ''}
        onChange={(event) => {
          const chosen = options.find((gatePass) => gatePass.id === event.target.value)
          onChange(
            chosen
              ? { kind: 'gate_pass', id: chosen.id, label: `Gate pass ${chosen.gate_pass_number}` }
              : null,
          )
        }}
        disabled={disabled}
      >
        <option value="">No gate pass</option>
        {options.map((gatePass) => (
          <option key={gatePass.id} value={gatePass.id}>
            {gatePass.gate_pass_number}
            {gatePass.receiving_date ? ` · ${formatDate(gatePass.receiving_date)}` : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Inbound sessions can name the delivery being received. */
function DeliveryPicker({ value, onChange, disabled }: ReferencePickerProps) {
  const { data } = useQuery<DeliveryList>('/client-portal/deliveries', { limit: 50 })
  const options = (data?.items ?? []).filter(
    (delivery) => String(delivery.status || '').toUpperCase() !== 'CANCELLED',
  )
  return (
    <label htmlFor="session-delivery">
      Delivery <span>Optional</span>
      <select
        id="session-delivery"
        className="field-input"
        value={value?.kind === 'delivery' ? value.id : ''}
        onChange={(event) => {
          const chosen = options.find((delivery) => delivery.id === event.target.value)
          onChange(
            chosen
              ? {
                  kind: 'delivery',
                  id: chosen.id,
                  label: `Delivery ${chosen.delivery_date ? formatDate(chosen.delivery_date) : chosen.id.slice(-8)}`,
                }
              : null,
          )
        }}
        disabled={disabled}
      >
        <option value="">No delivery</option>
        {options.map((delivery) => (
          <option key={delivery.id} value={delivery.id}>
            {delivery.delivery_date ? formatDate(delivery.delivery_date) : delivery.id.slice(-8)}
            {delivery.gate_pass_id ? ` · GP ${delivery.gate_pass_id.slice(-8)}` : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

export function ScanSessionPage() {
  const { notify, requestConfirm } = useFeatures()
  const { blocker, message: cameraBlockedMessage } = useCameraBlocker()
  const [phase, setPhase] = useState<Phase>('idle')
  const [session, setSessionState] = useState<ScanSessionState | null>(null)
  const sessionRef = useRef<ScanSessionState | null>(null)
  const [scanInput, setScanInput] = useState('')
  const [notes, setNotes] = useState('')
  const [location, setLocation] = useState('')
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [detailCode, setDetailCode] = useState<string | null>(null)
  const [detail, setDetail] = useState<DetailState>(EMPTY_DETAIL)
  const [cameraRequest, setCameraRequest] = useState<Promise<MediaStream> | null>(null)
  const [queueFilter, setQueueFilter] = useState<'all' | 'ready' | 'attention' | 'saved'>('all')
  const inputRef = useRef<HTMLInputElement | null>(null)

  const setSession = useCallback((next: ScanSessionState | null) => {
    sessionRef.current = next
    setSessionState(next)
  }, [])

  const patchEntry = useCallback((code: string, patch: Partial<Omit<ScanEntry, 'code'>>) => {
    const current = sessionRef.current
    if (!current) return
    setSession(updateScanEntry(current, code, patch))
  }, [setSession])

  /** Patch a row with a lookup answer only while it is still the same queued
   * read; a tag removed or re-scanned meanwhile keeps its newer state. */
  const settleLookup = useCallback(
    (code: string, scannedAt: number, patch: Partial<Omit<ScanEntry, 'code' | 'scannedAt'>>) => {
      const current = sessionRef.current
      if (!current) return
      setSession(settleScanLookup(current, code, scannedAt, patch))
    },
    [setSession],
  )

  const focusInput = useCallback(() => {
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [])

  const counts = useMemo(() => (session ? scanCounts(session) : null), [session])
  const ATTENTION_STATES = ['error', 'not_found', 'failed', 'unreadable']
  const queueCounts = useMemo(() => {
    const entries = session?.entries ?? []
    return {
      all: entries.length,
      ready: entries.filter((entry) => entry.state === 'ready').length,
      attention: entries.filter((entry) => ATTENTION_STATES.includes(entry.state)).length,
      saved: entries.filter((entry) => entry.state === 'saved').length,
    }
  }, [session])
  const queueRows = useMemo(() => {
    const entries = session?.entries ?? []
    if (queueFilter === 'ready') return entries.filter((entry) => entry.state === 'ready')
    if (queueFilter === 'attention') return entries.filter((entry) => ATTENTION_STATES.includes(entry.state))
    if (queueFilter === 'saved') return entries.filter((entry) => entry.state === 'saved')
    return entries
  }, [session, queueFilter])
  const config = session ? SCAN_MODES[session.mode] : null
  const detailEntry = detailCode
    ? session?.entries.find((entry) => entry.code === detailCode) ?? null
    : null
  const detailLinen = detail.linen ?? detailEntry?.linen ?? null
  const needsAttention = counts ? counts.failed + counts.skipped : 0

  const verifyEntry = useCallback(async (entry: ScanEntry) => {
    const { code, scannedAt } = entry
    patchEntry(code, { state: 'checking', message: undefined })
    try {
      const response = await dataApi.get<Linen>(`/client-portal/linens/${encodeURIComponent(code)}`)
      settleLookup(code, scannedAt, { state: 'ready', linen: response.data, message: undefined })
    } catch (caught) {
      const failure = scanError(caught)
      settleLookup(code, scannedAt, { state: failure.state, message: failure.message })
    }
  }, [patchEntry, settleLookup])

  const processScan = useCallback((raw: string) => {
    const current = sessionRef.current
    if (!current || phase === 'saving' || phase === 'summary') return
    const result = recordScan(current, raw)
    setSession(result.session)
    setScanInput('')
    focusInput()

    if (result.outcome === 'duplicate') {
      notify(`Already scanned ${result.entry?.code ?? 'that tag'} in this session.`, 'info')
      return
    }
    if (result.outcome === 'unreadable') {
      notify('That QR was not a recognised linen tag.', 'error')
      return
    }
    if (result.entry) void verifyEntry(result.entry)
  }, [focusInput, notify, phase, setSession, verifyEntry])

  const startSession = useCallback((mode: ScanMode) => {
    // Call getUserMedia() directly inside the tap that started the session so
    // iOS Safari can show its camera permission prompt. Awaiting the lazy
    // scanner import first would lose the user gesture and the prompt.
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    let request: Promise<MediaStream> | null = null
    if (media?.getUserMedia) {
      try {
        request = media.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })
        request.catch(() => {
          // Denial/permission errors are surfaced by TagCameraScanner.
        })
      } catch {
        request = null
      }
    }
    setCameraRequest(request)
    setSession(createScanSession(mode))
    setPhase('active')
    setScanInput('')
    setNotes('')
    setLocation('')
    setProgress({ done: 0, total: 0 })
    setDetailCode(null)
    focusInput()
  }, [focusInput, setSession])

  const resetSession = useCallback(() => {
    setSession(null)
    setCameraRequest(null)
    setPhase('idle')
    setScanInput('')
    setDetailCode(null)
    setDetail(EMPTY_DETAIL)
    setProgress({ done: 0, total: 0 })
  }, [setSession])

  const discardSession = useCallback(() => {
    requestConfirm({
      title: 'Discard this scan session?',
      body: 'Nothing has been written for the pieces still in the queue. Recorded pieces stay recorded.',
      confirmLabel: 'Discard session',
      tone: 'danger',
      onConfirm: resetSession,
    })
  }, [requestConfirm, resetSession])

  const chooseReference = useCallback((reference: ScanReference | null) => {
    const current = sessionRef.current
    if (!current) return
    setSession(withScanReference(current, reference))
  }, [setSession])

  const submitCodes = useCallback(async (codes: string[]) => {
    const current = sessionRef.current
    if (!current || codes.length === 0) return
    // One payload for the batch: the session's gate pass / delivery is
    // repeated on every scan so all pieces land on the same document.
    const payload = scanSubmitPayload(current, {
      notes: notes.trim() || undefined,
      location: location.trim() || undefined,
    })
    setPhase('saving')
    setProgress({ done: 0, total: codes.length })

    let done = 0
    for (const code of codes) {
      patchEntry(code, { state: 'saving', message: undefined })
      try {
        const response = await dataApi.post<Linen>(
          `/client-portal/linens/${encodeURIComponent(code)}/scan`,
          payload,
        )
        patchEntry(code, {
          state: 'saved',
          linen: response.data,
          savedAt: Date.now(),
          message: undefined,
        })
      } catch (caught) {
        patchEntry(code, { state: 'failed', message: errorMessage(caught) })
      }
      done += 1
      setProgress({ done, total: codes.length })
    }

    setPhase('summary')
    window.dispatchEvent(new Event('ll_hotel:refresh'))
    const finalCounts = sessionRef.current ? scanCounts(sessionRef.current) : null
    if (finalCounts) {
      notify(
        finalCounts.failed
          ? `${finalCounts.saved} recorded. ${finalCounts.failed} could not be recorded.`
          : `${finalCounts.saved} scanned piece${finalCounts.saved === 1 ? '' : 's'} recorded.`,
        finalCounts.failed ? 'info' : 'success',
      )
    }
  }, [location, notes, notify, patchEntry])

  const submitSession = useCallback(() => {
    const current = sessionRef.current
    if (!current) return
    if (!canSubmit(current)) {
      if (scanCounts(current).checking) notify('Wait for the tag lookups to finish.', 'info')
      else notify('Scan at least one linen tag before recording the session.', 'info')
      return
    }
    void submitCodes(readyCodes(current))
  }, [notify, submitCodes])

  const retryFailed = useCallback(() => {
    const current = sessionRef.current
    if (!current) return
    const codes = retryableCodes(current)
    if (codes.length === 0) return
    void submitCodes(codes)
  }, [submitCodes])

  const removeEntry = useCallback((entry: ScanEntry) => {
    const current = sessionRef.current
    if (!current) return
    setSession(removeScanEntry(current, entry.code))
    if (detailCode === entry.code) setDetailCode(null)
  }, [detailCode, setSession])

  useEffect(() => {
    if (!detailCode) {
      setDetail(EMPTY_DETAIL)
      return
    }
    let cancelled = false
    setDetail({ linen: null, events: [], loading: true, error: null })
    const load = async () => {
      const [linenResult, eventsResult] = await Promise.allSettled([
        dataApi.get<Linen>(`/client-portal/linens/${encodeURIComponent(detailCode)}`),
        dataApi.get<{ items?: LinenEvent[] }>(
          `/client-portal/linens/${encodeURIComponent(detailCode)}/events`,
          { params: { limit: 100 } },
        ),
      ])
      if (cancelled) return
      const errors: string[] = []
      let linen: Linen | null = null
      let events: LinenEvent[] = []
      if (linenResult.status === 'fulfilled') {
        linen = linenResult.value.data
      } else {
        errors.push(errorMessage(linenResult.reason))
      }
      if (eventsResult.status === 'fulfilled') {
        events = eventsResult.value.data.items ?? []
      } else {
        errors.push(`History could not be loaded: ${errorMessage(eventsResult.reason)}`)
      }
      setDetail({ linen, events, loading: false, error: errors.join(' ') || null })
      if (linen) patchEntry(detailCode, { linen })
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [detailCode, patchEntry])

  useEffect(() => {
    if (phase !== 'active' || !session) return
    const hasUnsaved = session.entries.some(
      (entry) => entry.state === 'ready' || entry.state === 'checking',
    )
    if (!hasUnsaved) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [phase, session])

  if (phase === 'idle' || !session || !config) {
    return (
      <>
        <PageHeader
          title="Scan session"
          subtitle="Batch scan linen leaving for the laundry or returning to your hotel"
        />
        {cameraBlockedMessage ? (
          <Notice
            tone={blocker === 'denied' ? 'warning' : 'danger'}
            title={
              blocker === 'denied'
                ? 'Camera is blocked for this site'
                : 'Camera cannot start on this address'
            }
          >
            {cameraBlockedMessage}
          </Notice>
        ) : null}
        <Panel className="scan-mode-panel">
          <div className="scan-mode-panel__heading">
            <ScanLine aria-hidden="true" />
            <div>
              <h2>Start a scanning session</h2>
              <p>
                Keep scanning piece after piece. Nothing is written until you finish the session,
                then every valid tag is recorded together.
              </p>
            </div>
          </div>
          <div className="scan-mode-grid">
            <button
              type="button"
              className="scan-mode-card"
              onClick={() => startSession('outbound')}
              aria-label="Start a session sending linen to the laundry"
            >
              <span className="scan-mode-card__icon" aria-hidden="true"><PackageOpen /></span>
              <span className="scan-mode-card__eyebrow">Outbound</span>
              <strong>Sending to laundry</strong>
              <span className="scan-mode-card__copy">{SCAN_MODES.outbound.description}</span>
              <span className="scan-mode-card__target">
                Records as <b>{SCAN_MODES.outbound.targetLabel}</b>
                <ArrowRight aria-hidden="true" />
              </span>
            </button>
            <button
              type="button"
              className="scan-mode-card"
              onClick={() => startSession('inbound')}
              aria-label="Start a session receiving linen from the laundry"
            >
              <span className="scan-mode-card__icon" aria-hidden="true"><PackageCheck /></span>
              <span className="scan-mode-card__eyebrow">Inbound</span>
              <strong>Received from laundry</strong>
              <span className="scan-mode-card__copy">{SCAN_MODES.inbound.description}</span>
              <span className="scan-mode-card__target">
                Records as <b>{SCAN_MODES.inbound.targetLabel}</b>
                <ArrowRight aria-hidden="true" />
              </span>
            </button>
          </div>
          <p className="scan-mode-panel__hint">
            Your browser will ask to use the camera when a session starts. If camera access is
            blocked, allow it in your browser's site settings or type tags manually. Need to check
            one tag only? Use <Link to="/linens">Linen tags</Link> for a single lookup and its full
            movement history.
          </p>
        </Panel>
      </>
    )
  }

  const submitting = phase === 'saving'

  return (
    <>
      <PageHeader
        title={session.mode === 'outbound' ? 'Sending to laundry' : 'Received from laundry'}
        subtitle={`Batch session started ${formatDateTime(session.startedAt)}`}
      />

      {phase === 'summary' ? (
        <Notice
          tone={needsAttention ? 'warning' : 'success'}
          title={needsAttention ? 'Session finished with items to check' : 'Session recorded'}
        >
          {counts?.saved ?? 0} piece{(counts?.saved ?? 0) === 1 ? '' : 's'} recorded
          {needsAttention ? `, ${needsAttention} need attention before this session is complete.` : '.'}
        </Notice>
      ) : null}

      <Panel className="scan-session">
        <div className="scan-session__head">
          <div className="scan-session__title">
            <span className="linen-tag-card__eyebrow">
              {session.mode === 'outbound' ? 'Outbound session' : 'Inbound session'}
            </span>
            <h2>
              {config.title}
              <span aria-hidden="true"><ArrowRight /></span>
              <small>{config.targetLabel}</small>
            </h2>
            <p>{config.description}</p>
            {session.reference ? (
              <p className="scan-session__reference">
                Attached to <strong>{session.reference.label}</strong>
              </p>
            ) : null}
          </div>
          <div className="scan-session__actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={discardSession}
              disabled={submitting}
            >
              <Trash2 aria-hidden="true" />
              Discard
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={submitSession}
              disabled={!counts || counts.ready === 0 || counts.checking > 0 || submitting}
            >
              {submitting ? <LoaderCircle className="is-spinning" aria-hidden="true" /> : <CheckCircle2 aria-hidden="true" />}
              {submitting
                ? `Recording ${progress.done} of ${progress.total}…`
                : `Record ${counts?.ready ?? 0} piece${(counts?.ready ?? 0) === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>

        <div className="scan-session__stats" aria-label="Session progress">
          <div><span>Scanned</span><strong>{counts?.total ?? 0}</strong></div>
          <div><span>Ready</span><strong>{counts?.ready ?? 0}</strong></div>
          <div><span>Recorded</span><strong>{counts?.saved ?? 0}</strong></div>
          <div className={needsAttention ? 'has-attention' : undefined}>
            <span>Needs attention</span><strong>{needsAttention}</strong>
          </div>
        </div>

        {submitting && progress.total > 0 ? (
          <div className="scan-progress-block" role="status" aria-live="polite">
            <div className="scan-progress-label">
              <span>Recording pieces</span>
              <span>{progress.done} / {progress.total}</span>
            </div>
            <div
              className="scan-progress"
              role="progressbar"
              aria-valuenow={progress.done}
              aria-valuemin={0}
              aria-valuemax={progress.total}
            >
              <span style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} />
            </div>
          </div>
        ) : null}

        <div className="linen-scan-grid">
          <TagCameraScanner onCode={processScan} initialStream={cameraRequest} />

          <div className="linen-lookup">
            <form
              className="linen-lookup__form"
              onSubmit={(event) => {
                event.preventDefault()
                if (scanInput.trim()) processScan(scanInput)
              }}
            >
              <label htmlFor="session-tag-input">Scan or type a linen tag</label>
              <div className="linen-lookup__controls">
                <input
                  ref={inputRef}
                  id="session-tag-input"
                  className="field-input"
                  value={scanInput}
                  onChange={(event) => setScanInput(event.target.value)}
                  placeholder="Example: BSG-A0001XL or LL-0001"
                  autoComplete="off"
                  disabled={submitting}
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting || !scanInput.trim()}
                >
                  <ScanLine aria-hidden="true" />
                  Add scan
                </button>
              </div>
            </form>

            <div className="scan-session__meta">
              {session.mode === 'outbound' ? (
                <GatePassPicker
                  value={session.reference}
                  onChange={chooseReference}
                  disabled={submitting}
                />
              ) : (
                <DeliveryPicker
                  value={session.reference}
                  onChange={chooseReference}
                  disabled={submitting}
                />
              )}
              <label htmlFor="session-location">
                Location / station <span>Optional</span>
                <input
                  id="session-location"
                  className="field-input"
                  value={location}
                  onChange={(event) => setLocation(event.target.value)}
                  placeholder="e.g. Loading bay"
                  maxLength={120}
                  disabled={submitting}
                />
              </label>
              <label htmlFor="session-notes">
                Session note <span>Optional</span>
                <textarea
                  id="session-notes"
                  className="field-input"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Applied to every piece recorded in this batch"
                  maxLength={500}
                  rows={2}
                  disabled={submitting}
                />
              </label>
            </div>

            <p className="linen-action-hint">
              The input stays focused after each scan so a keyboard-wedge or Bluetooth scanner can
              keep reading without a tap. Duplicate tags are ignored within the session.
            </p>
          </div>
        </div>

        <section className="scan-session__queue" aria-labelledby="scan-queue-title">
          <div className="scan-session__queue-heading">
            <h3 id="scan-queue-title">Scanned pieces</h3>
            <span>{counts?.total ?? 0} scanned · newest first</span>
          </div>

          {session.entries.length > 0 ? (
            <div className="fp-chip-row" role="group" aria-label="Filter scanned pieces">
              {(
                [
                  ['all', 'All', queueCounts.all],
                  ['ready', 'Ready', queueCounts.ready],
                  ['attention', 'Attention', queueCounts.attention],
                  ['saved', 'Recorded', queueCounts.saved],
                ] as const
              ).map(([value, label, count]) => (
                <button
                  key={value}
                  type="button"
                  className={`fp-chip-toggle${queueFilter === value ? ' is-active' : ''}`}
                  aria-pressed={queueFilter === value}
                  onClick={() => setQueueFilter(value)}
                >
                  {label} {count}
                </button>
              ))}
            </div>
          ) : null}

          {!session.entries.length ? (
            <div className="linen-lookup__empty">
              <ScanLine aria-hidden="true" />
              <p>No tags scanned yet. Start the camera or type a tag to add the first piece.</p>
            </div>
          ) : queueRows.length === 0 ? (
            <div className="linen-lookup__empty">
              <ScanLine aria-hidden="true" />
              <p>No pieces in this filter.</p>
            </div>
          ) : (
            <ul className="scan-queue">
              {queueRows.map((entry) => {
                const state = ENTRY_STATE[entry.state]
                const canRemove = entry.state !== 'saved' && entry.state !== 'saving'
                return (
                  <li key={entry.code} className={`scan-row is-${entry.state}`}>
                    <div className="scan-row__main">
                      <code className="scan-row__code">{entry.code}</code>
                      <div className="scan-row__identity">
                        <strong>{entryTitle(entry)}</strong>
                        {entryMeta(entry) ? <small>{entryMeta(entry)}</small> : null}
                      </div>
                      {entry.linen?.status ? <StatusChip status={entry.linen.status} /> : null}
                      {entry.linen?.status ? (
                        <span className={CUSTODY_META[custodyOf(entry.linen.status)].tone}>
                          {CUSTODY_META[custodyOf(entry.linen.status)].label}
                        </span>
                      ) : null}
                      {entry.linen?.status && session.mode === 'outbound' && custodyOf(entry.linen.status) === 'laundry' ? (
                        <span className="chip chip-warning" title="This piece is already with the laundry">Already with laundry</span>
                      ) : null}
                      {entry.linen?.status && session.mode === 'inbound' && custodyOf(entry.linen.status) === 'hotel' ? (
                        <span className="chip chip-warning" title="This piece is already at the hotel">Already at hotel</span>
                      ) : null}
                      <span className={`scan-chip ${state.className}`}>{state.label}</span>
                      {entry.message ? <p className="scan-row__message">{entry.message}</p> : null}
                    </div>
                    <div className="scan-row__actions">
                      {entry.state !== 'unreadable' ? (
                        <button
                          type="button"
                          className="btn btn-ghost fp-icon-button"
                          onClick={() => setDetailCode(entry.code)}
                          aria-label={`View details for ${entry.code}`}
                          title="View tag details and history"
                        >
                          <Eye aria-hidden="true" />
                        </button>
                      ) : null}
                      {entry.state === 'error' || entry.state === 'not_found' ? (
                        <button
                          type="button"
                          className="btn btn-ghost fp-icon-button"
                          onClick={() => void verifyEntry(entry)}
                          aria-label={`Retry lookup for ${entry.code}`}
                          title="Retry tag lookup"
                          disabled={submitting}
                        >
                          <RefreshCw aria-hidden="true" />
                        </button>
                      ) : null}
                      {canRemove ? (
                        <button
                          type="button"
                          className="btn btn-ghost fp-icon-button"
                          onClick={() => removeEntry(entry)}
                          aria-label={`Remove ${entry.code} from this session`}
                          title="Remove from session"
                          disabled={submitting}
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {phase === 'summary' ? (
          <div className="scan-session__finish">
            <div>
              <h3>Session complete</h3>
              <p>
                {counts?.saved ?? 0} recorded, {counts?.failed ?? 0} failed, {counts?.skipped ?? 0} skipped.
                {needsAttention ? ' Retry failed rows or start a new session for the remaining pieces.' : ''}
              </p>
            </div>
            <div className="scan-session__actions">
              {(counts?.failed ?? 0) > 0 ? (
                <button type="button" className="btn btn-secondary" onClick={retryFailed}>
                  <RefreshCw aria-hidden="true" />
                  Retry failed ({(counts?.failed ?? 0)})
                </button>
              ) : null}
              <Link to="/linens" className="btn btn-secondary">
                <Eye aria-hidden="true" />
                View linen tags
              </Link>
              <button type="button" className="btn btn-primary" onClick={resetSession}>
                <ScanLine aria-hidden="true" />
                New session
              </button>
            </div>
          </div>
        ) : null}
      </Panel>

      <Drawer
        open={Boolean(detailCode)}
        title={detailCode ? `Linen ${detailCode}` : 'Linen details'}
        onClose={() => setDetailCode(null)}
      >
        {detail.loading ? (
          <p className="scan-detail__loading" role="status">
            <LoaderCircle className="is-spinning" aria-hidden="true" />
            Loading tag details…
          </p>
        ) : (
          <>
            {detail.error ? (
              <Notice tone="warning" title="Some details could not be refreshed">
                {detail.error}
              </Notice>
            ) : null}

            {detailLinen ? (
              <>
                <div className="scan-detail__head">
                  <div>
                    <span className="linen-tag-card__eyebrow">Scanned QR</span>
                    <h3>{detailLinen.linen_id}</h3>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <span className={CUSTODY_META[custodyOf(detailLinen.status)].tone}>
                      {CUSTODY_META[custodyOf(detailLinen.status)].label}
                    </span>
                    <StatusChip status={detailLinen.status || 'Unknown'} />
                  </div>
                </div>

                <LiveTag linenId={detailLinen.linen_id} compact />

                <dl className="linen-tag-card__details">
                  <div><dt>Item</dt><dd>{detailLinen.item_type || detailLinen.category || '-'}</dd></div>
                  <div><dt>Description</dt><dd>{detailLinen.description || '-'}</dd></div>
                  <div><dt>Size / color</dt><dd>{[detailLinen.size, detailLinen.color].filter(Boolean).join(' / ') || '-'}</dd></div>
                  <div><dt>Condition</dt><dd>{detailLinen.condition || '-'}</dd></div>
                  <div><dt>Department</dt><dd>{detailLinen.department || '-'}</dd></div>
                  <div><dt>Wash count</dt><dd>{formatNumber(detailLinen.wash_count)}</dd></div>
                  <div><dt>Last scanned</dt><dd>{formatDate(detailLinen.last_scanned_date)}</dd></div>
                </dl>
              </>
            ) : (
              <Notice tone="warning" title="Tag details are not available">
                The linen service did not return this tag. It may have been removed or belong to
                another hotel.
              </Notice>
            )}

            <section className="scan-detail__history" aria-labelledby="scan-detail-history-title">
              <div className="linen-history__heading">
                <h3 id="scan-detail-history-title">Movement history</h3>
                <span>{detail.events.length} recent event{detail.events.length === 1 ? '' : 's'}</span>
              </div>
              <MovementHistory events={detail.events} />
            </section>
          </>
        )}
      </Drawer>
    </>
  )
}
