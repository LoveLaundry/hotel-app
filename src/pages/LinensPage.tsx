import { useCallback, useMemo, useState } from 'react'
import { AlertTriangle, Camera, Check, Search, Shirt, X } from 'lucide-react'
import { dataApi, errorMessage, errorStatus } from '../api/client'
import { formatDate, formatNumber, useQuery } from '../api/hooks'
import {
  DataFreshness,
  FeatureTable,
  RefreshButton,
  TruncatedText,
} from '../features/feature-pack/components'
import { TagCameraScanner } from '../components/TagCameraScanner'
import { LiveTag } from '../components/LiveTag'
import { ServerFiltersBar, serverListParams, useServerFilters } from '../components/ServerFilters'
import { parseLinenTag } from '../features/linens/tag-parser'
import {
  actionLabel,
  CUSTODY_META,
  custodyOf,
  LINEN_STATUS_OPTIONS,
  type Linen,
  type LinenEvent,
} from '../features/linens/model'
import { formatDateTime } from '../features/feature-pack/utils'
import { Notice, PageHeader, Panel, StatusChip } from '../ui/kit'

interface LinenResponse {
  total: number
  items: Linen[]
}

type HotelAction = 'linen_out' | 'confirm_receipt' | 'mark_missing' | 'mark_damaged'

const ACTIONS: { action: HotelAction; label: string }[] = [
  { action: 'linen_out', label: 'Record linen outbound' },
  { action: 'confirm_receipt', label: 'Confirm receipt' },
  { action: 'mark_missing', label: 'Mark missing' },
  { action: 'mark_damaged', label: 'Mark damaged' },
]

/** The custody action that makes sense for a tag's current status. */
function primaryActionFor(status?: string | null): HotelAction | null {
  const value = (status || '').toUpperCase()
  if (!value || value === 'AT_CLIENT' || value === 'IN_STOCK') return 'linen_out'
  if (['COLLECTED', 'AT_LAUNDRY', 'WASHING', 'DRYING', 'PRESSING', 'READY', 'DELIVERED'].includes(value)) {
    return 'confirm_receipt'
  }
  return null
}

export function LinensPage() {
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)
  const [custodyFilter, setCustodyFilter] = useState<'all' | 'hotel' | 'laundry' | 'exception'>('all')
  const { filters, settled, set: setFilter, isActive } = useServerFilters()
  const set = (patch: Parameters<typeof setFilter>[0]) => {
    setFilter(patch)
    setPage(0)
  }
  const [rawTag, setRawTag] = useState('')
  const [selected, setSelected] = useState<Linen | null>(null)
  const [events, setEvents] = useState<LinenEvent[]>([])
  const [historyFilter, setHistoryFilter] = useState<'all' | 'handover'>('all')
  const [notes, setNotes] = useState('')
  const [tagBusy, setTagBusy] = useState(false)
  const [actionBusy, setActionBusy] = useState<HotelAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)

  const params = useMemo(
    () => ({
      ...serverListParams(
        settled,
        { skip: page * pageSize, limit: pageSize },
        { searchParam: 'search', dates: false, sort: false },
      ),
      ...(custodyFilter === 'all' ? {} : { custody: custodyFilter }),
    }),
    [settled, page, pageSize, custodyFilter],
  )
  const {
    data,
    error: listError,
    loading,
    updating,
    lastUpdated,
    truncated,
    reload,
  } = useQuery<LinenResponse>('/client-portal/linens', params)
  const rows = data?.items ?? []
  const total = data?.total ?? 0
  const custodyCounts = useMemo(() => {
    const counts = { hotel: 0, laundry: 0, attention: 0 }
    for (const row of rows) {
      const status = (row.status || '').toUpperCase()
      if (status === 'MISSING' || status === 'DAMAGED') counts.attention += 1
      else if (status === 'IN_STOCK' || status === 'AT_CLIENT') counts.hotel += 1
      else if (status) counts.laundry += 1
    }
    return counts
  }, [rows])
  const pagination = useMemo(
    () => ({ page, pageSize, total, onPageChange: setPage, onPageSizeChange: setPageSize }),
    [page, pageSize, total],
  )
  const handovers = useMemo(
    () => events.filter((event) => custodyOf(event.from_status) !== custodyOf(event.to_status)),
    [events],
  )
  const shownEvents = historyFilter === 'handover' ? handovers : events

  const selectTag = useCallback(async (value: string) => {
    const code = parseLinenTag(value)
    if (!code) {
      setSelected(null)
      setEvents([])
      setError('That QR value is not a recognised linen tag. Check the label or enter the full code printed below the QR.')
      setFeedback(null)
      return
    }

    setRawTag(code)
    setTagBusy(true)
    setError(null)
    setFeedback(null)
    setSelected(null)
    setEvents([])
    try {
      const response = await dataApi.get<Linen>(`/client-portal/linens/${encodeURIComponent(code)}`)
      setSelected(response.data)
      try {
        const history = await dataApi.get<{ items?: LinenEvent[] }>(
          `/client-portal/linens/${encodeURIComponent(code)}/events`,
          { params: { limit: 100 } },
        )
        setEvents(history.data.items ?? [])
      } catch (historyError: unknown) {
        setError(`Tag loaded, but scan history could not be refreshed: ${errorMessage(historyError)}`)
      }
    } catch (requestError: unknown) {
      const status = errorStatus(requestError)
      if (status === 404) {
        setError('That tag is not registered for this hotel. Check that the label belongs to your property.')
      } else if (status === 400) {
        setError('The linen service did not recognise that tag format. Scan the QR again or type the full printed code.')
      } else {
        setError(errorMessage(requestError))
      }
    } finally {
      setTagBusy(false)
    }
  }, [])

  const onCameraCode = useCallback((value: string) => {
    void selectTag(value)
  }, [selectTag])

  const clearTag = () => {
    setRawTag('')
    setSelected(null)
    setEvents([])
    setError(null)
    setFeedback(null)
  }

  async function submitAction(action: HotelAction) {
    if (!selected || actionBusy) return
    setActionBusy(action)
    setError(null)
    setFeedback(null)
    try {
      const response = await dataApi.post<Linen>(
        `/client-portal/linens/${encodeURIComponent(selected.linen_id)}/scan`,
        { action, notes: notes.trim() || undefined },
      )
      setSelected(response.data)
      setFeedback(`${actionLabel(action)} was recorded in the linen history.`)
      reload()
      try {
        const history = await dataApi.get<{ items?: LinenEvent[] }>(
          `/client-portal/linens/${encodeURIComponent(selected.linen_id)}/events`,
          { params: { limit: 100 } },
        )
        setEvents(history.data.items ?? [])
      } catch (historyError: unknown) {
        setError(`The scan was recorded, but history could not be refreshed: ${errorMessage(historyError)}`)
      }
    } catch (requestError: unknown) {
      setError(errorMessage(requestError))
    } finally {
      setActionBusy(null)
    }
  }

  const columns = useMemo(() => [
    {
      key: 'tag',
      label: 'Linen tag',
      cardLabel: true,
      render: (row: Linen) => (
        <button type="button" className="link-button" onClick={() => void selectTag(row.linen_id)}>
          <TruncatedText value={row.linen_id} max={22} />
        </button>
      ),
      exportValue: (row: Linen) => row.linen_id,
      sortValue: (row: Linen) => row.linen_id,
    },
    {
      key: 'item',
      label: 'Item',
      render: (row: Linen) => row.item_type || row.category || '-',
      exportValue: (row: Linen) => row.item_type || row.category || '',
      sortValue: (row: Linen) => row.item_type || row.category || '',
    },
    {
      key: 'status',
      label: 'Status',
      render: (row: Linen) => <StatusChip status={row.status || 'Unknown'} />,
      exportValue: (row: Linen) => row.status || '',
      sortValue: (row: Linen) => row.status || '',
    },
    {
      key: 'custody',
      label: 'Custody',
      render: (row: Linen) => {
        const meta = CUSTODY_META[custodyOf(row.status)]
        return <span className={meta.tone}>{meta.label}</span>
      },
      exportValue: (row: Linen) => custodyOf(row.status),
      sortValue: (row: Linen) => custodyOf(row.status),
    },
    {
      key: 'last-scanned',
      label: 'Last scan',
      render: (row: Linen) => formatDate(row.last_scanned_date),
      exportValue: (row: Linen) => row.last_scanned_date || '',
      sortValue: (row: Linen) => row.last_scanned_date || '',
    },
  ], [selectTag])

  return (
    <>
      <PageHeader
        title="Linen tracking"
        subtitle="Verify tagged linen and record hotel-side custody changes"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh linen list" />
          </>
        }
      />

      <ServerFiltersBar
        filters={filters}
        onChange={set}
        statusOptions={LINEN_STATUS_OPTIONS}
        showDates={false}
        showSort={false}
      />
      <div className="fp-chip-row" role="group" aria-label="Custody filter">
        {(
          [
            ['all', 'All custody'],
            ['hotel', 'With hotel'],
            ['laundry', 'With laundry'],
            ['exception', 'Exception'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`fp-chip-toggle${custodyFilter === value ? ' is-active' : ''}`}
            aria-pressed={custodyFilter === value}
            onClick={() => {
              setCustodyFilter(value)
              setPage(0)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {isActive ? (
        <p className="fp-filter-scope" role="note">
          Filters are applied by the server across all records, not just this page.
        </p>
      ) : null}

      {rows.length > 0 ? (
        <div className="fp-list-insights" role="status">
          <span><strong>{rows.length}</strong> tags on this page</span>
          <span><strong>{custodyCounts.hotel}</strong> at hotel</span>
          <span><strong>{custodyCounts.laundry}</strong> with laundry</span>
          <span><strong>{custodyCounts.attention}</strong> need attention</span>
        </div>
      ) : null}

      <Panel className="linen-workspace">
        <div className="linen-workspace__heading">
          <div>
            <h2><Shirt aria-hidden="true" /> Scan or look up a linen tag</h2>
            <p>Scan a QR label or enter its structured tag to check status and movement history.</p>
          </div>
        </div>

        <div className="linen-scan-grid">
          <TagCameraScanner onCode={onCameraCode} />
          <div className="linen-lookup">
            <form
              className="linen-lookup__form"
              onSubmit={(event) => {
                event.preventDefault()
                void selectTag(rawTag)
              }}
            >
              <label htmlFor="linen-tag-input">Linen tag or QR value</label>
              <div className="linen-lookup__controls">
                <div className="linen-lookup__field">
                  <input
                    id="linen-tag-input"
                    className="field-input linen-lookup__input"
                    value={rawTag}
                    onChange={(event) => {
                      setRawTag(event.target.value)
                      setSelected(null)
                      setEvents([])
                      setError(null)
                      setFeedback(null)
                    }}
                    placeholder="Example: BSG-A0001XL"
                    autoComplete="off"
                  />
                  {rawTag ? (
                    <button
                      type="button"
                      className="linen-lookup__clear"
                      onClick={clearTag}
                      aria-label="Clear the tag input"
                    >
                      <X aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
                <button type="submit" className="btn btn-primary" disabled={tagBusy || !rawTag.trim()}>
                  <Search aria-hidden="true" />
                  {tagBusy ? 'Looking up…' : 'Look up'}
                </button>
              </div>
            </form>

            {error ? <Notice tone="danger" title="Unable to complete this request">{error}</Notice> : null}
            {feedback ? <Notice tone="success" title="Scan recorded">{feedback}</Notice> : null}

            {selected ? (
              <section className="linen-tag-card" aria-label="Selected linen tag">
                <div className="linen-tag-card__title">
                  <div>
                    <span className="linen-tag-card__eyebrow">Verified linen tag</span>
                    <h3>{selected.linen_id}</h3>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    <span className={CUSTODY_META[custodyOf(selected.status)].tone}>
                      {CUSTODY_META[custodyOf(selected.status)].label}
                    </span>
                    <StatusChip status={selected.status || 'Unknown'} />
                  </div>
                </div>
                <LiveTag linenId={selected.linen_id} compact />
                <dl className="linen-tag-card__details">
                  <div><dt>Item</dt><dd>{selected.item_type || selected.category || '-'}</dd></div>
                  <div><dt>Size / color</dt><dd>{[selected.size, selected.color].filter(Boolean).join(' / ') || '-'}</dd></div>
                  <div><dt>Condition</dt><dd>{selected.condition || '-'}</dd></div>
                  <div><dt>Wash count</dt><dd>{formatNumber(selected.wash_count)}</dd></div>
                  <div><dt>Last scanned</dt><dd>{formatDate(selected.last_scanned_date)}</dd></div>
                  {selected.department ? <div><dt>Department</dt><dd>{selected.department}</dd></div> : null}
                </dl>

                <label className="linen-notes" htmlFor="linen-action-notes">
                  Scan note <span>Optional</span>
                  <textarea
                    id="linen-action-notes"
                    className="field-input"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    maxLength={500}
                    rows={2}
                    placeholder="Add context for the audit history"
                  />
                </label>

                <div className="linen-actions" aria-label="Hotel-side linen actions">
                  {ACTIONS.map(({ action, label }) => (
                    <button
                      key={action}
                      type="button"
                      className={action === primaryActionFor(selected.status) ? 'btn btn-primary' : 'btn btn-secondary'}
                      disabled={Boolean(actionBusy) || tagBusy}
                      onClick={() => void submitAction(action)}
                    >
                      {action === 'mark_missing' || action === 'mark_damaged' ? (
                        <AlertTriangle aria-hidden="true" />
                      ) : (
                        <Check aria-hidden="true" />
                      )}
                      {actionBusy === action ? 'Saving…' : label}
                    </button>
                  ))}
                </div>
                <p className="linen-action-hint">
                  Laundry processing steps are intentionally unavailable in the hotel portal.
                </p>
              </section>
            ) : (
              <div className="linen-lookup__empty">
                <Camera aria-hidden="true" />
                <p>Scan or look up a tag to see its current status and hotel scan history.</p>
              </div>
            )}
          </div>
        </div>

        {selected ? (
          <section className="linen-history" aria-labelledby="linen-history-title">
            <div className="linen-history__heading">
              <h3 id="linen-history-title">Movement history</h3>
              <span>{events.length} recent event{events.length === 1 ? '' : 's'}</span>
            </div>
            <div className="fp-chip-row" role="group" aria-label="Movement history filter">
              <button
                type="button"
                className={`fp-chip-toggle${historyFilter === 'all' ? ' is-active' : ''}`}
                aria-pressed={historyFilter === 'all'}
                onClick={() => setHistoryFilter('all')}
              >
                All events {events.length}
              </button>
              <button
                type="button"
                className={`fp-chip-toggle${historyFilter === 'handover' ? ' is-active' : ''}`}
                aria-pressed={historyFilter === 'handover'}
                onClick={() => setHistoryFilter('handover')}
              >
                Handovers only {handovers.length}
              </button>
            </div>
            {shownEvents.length ? (
              <ol className="linen-history__list">
                {shownEvents.map((event) => (
                  <li key={event.id}>
                    <span className="linen-history__marker" aria-hidden="true" />
                    <div className="linen-history__event">
                      <div><strong>{actionLabel(event.action)}</strong><time>{formatDateTime(event.timestamp)}</time></div>
                      <p className="linen-history__flow">
  <StatusChip status={event.from_status || 'Unknown'} />
  <span aria-hidden="true">→</span>
  <StatusChip status={event.to_status} />
  {custodyOf(event.from_status) !== custodyOf(event.to_status) ? (
    <span className="chip chip-warning">Handover</span>
  ) : null}
</p>
                      {event.user || event.actor_side ? (
                        <small className="linen-history__actor">
                          {event.actor_side ? (
                            <span className={`chip ${String(event.actor_side).toUpperCase() === 'HOTEL' ? 'chip-positive' : 'chip-warning'}`}>
                              {event.actor_side}
                            </span>
                          ) : null}
                          {event.user}
                        </small>
                      ) : null}
                      {event.notes ? <small>{event.notes}</small> : null}
                    </div>
                  </li>
                ))}
              </ol>
            ) : historyFilter === 'handover' ? (
              <p className="linen-history__empty">No custody handovers recorded for this tag.</p>
            ) : (
              <p className="linen-history__empty">No movement events have been recorded for this tag.</p>
            )}
          </section>
        ) : null}
      </Panel>

      {truncated ? (
        <p className="fp-inline-warning" role="status">
          Some linen records on this page were hidden because the response exceeded the safety limit.
        </p>
      ) : null}

      <FeatureTable
        namespace="hotel-linens"
        caption="Linen tags"
        rows={rows}
        columns={columns}
        loading={loading}
        error={listError}
        onRetry={reload}
        serverPagination={pagination}
        getRowId={(row) => row.id}
        getStatus={(row) => row.status ?? ''}
        getDate={(row) => row.last_scanned_date ?? ''}
        searchText={(row) => [row.linen_id, row.category, row.item_type, row.description, row.status]}
        detailTitle={(row) => `Linen tag ${row.linen_id}`}
        renderDetail={(row) => (
          <>
            <LiveTag linenId={row.linen_id} compact />
            <div className="fp-detail-grid">
            <div><span>Tag</span><strong>{row.linen_id}</strong></div>
            <div><span>Custody</span><strong>{CUSTODY_META[custodyOf(row.status)].label}</strong></div>
            <div><span>Item</span><strong>{row.item_type || row.category || '-'}</strong></div>
            <div><span>Description</span><strong>{row.description || '-'}</strong></div>
            <div><span>Condition</span><strong>{row.condition || '-'}</strong></div>
            <div><span>Department</span><strong>{row.department || '-'}</strong></div>
            <div><span>Wash count</span><strong>{formatNumber(row.wash_count)}</strong></div>
            </div>
          </>
        )}
        emptyTitle="No linen tags are available"
        emptyDetail="Tags assigned to this hotel will appear here."
      />
    </>
  )
}
