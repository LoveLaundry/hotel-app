import { useMemo, useState } from 'react'
import { formatDate, useQuery } from '../api/hooks'
import { aggregateNestedItems, formatNumber, pieces } from '../features/feature-pack/utils'
import {
  DataFreshness,
  FeatureTable,
  RefreshButton,
  TruncatedText,
} from '../features/feature-pack/components'
import { ServerFiltersBar, serverListParams, useServerFilters } from '../components/ServerFilters'
import { PageHeader, StatusChip } from '../ui/kit'

interface GatePass {
  id: string
  gate_pass_number: string
  receiving_date: string
  received_by: string
  status: string
  quotation_id?: string | null
  hotel_id?: string | null
  items: unknown[]
}

interface Response {
  total: number
  items: GatePass[]
}

const GATE_PASS_STATUS: Record<string, { label: string; tone: string }> = {
  RECEIVED: { label: 'Collected by laundry', tone: 'chip chip-warning' },
  PROCESSING: { label: 'At the laundry', tone: 'chip chip-warning' },
  READY_FOR_DELIVERY: { label: 'Ready to return', tone: 'chip' },
  PARTIALLY_DELIVERED: { label: 'Partially returned', tone: 'chip chip-warning' },
  DELIVERED: { label: 'Returned to hotel', tone: 'chip chip-positive' },
  CANCELLED: { label: 'Cancelled', tone: 'chip chip-danger' },
}

function GatePassStatus({ status }: { status: string }) {
  const meta = GATE_PASS_STATUS[(status ?? '').toUpperCase()]
  return meta ? <span className={meta.tone}>{meta.label}</span> : <StatusChip status={status} />
}

const STATUS_OPTIONS = [
  { value: 'RECEIVED', label: 'Collected by laundry' },
  { value: 'PROCESSING', label: 'At the laundry' },
  { value: 'READY_FOR_DELIVERY', label: 'Ready to return' },
  { value: 'PARTIALLY_DELIVERED', label: 'Partially returned' },
  { value: 'DELIVERED', label: 'Returned to hotel' },
]

const SORT_OPTIONS = [
  { value: 'receiving_date', label: 'Collection date' },
  { value: 'gate_pass_number', label: 'Gate pass number' },
  { value: 'status', label: 'Status' },
]

export function GatePassesPage() {
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)
  const { filters, settled, set: setFilter, isActive } = useServerFilters()
  const set = (patch: Parameters<typeof setFilter>[0]) => {
    setFilter(patch)
    setPage(0)
  }
  const params = useMemo(
    () => serverListParams(settled, { skip: page * pageSize, limit: pageSize }),
    [settled, page, pageSize],
  )
  const { data, error, loading, updating, lastUpdated, truncated, reload } = useQuery<Response>(
    '/client-portal/gate-passes',
    params,
  )
  const rows = data?.items ?? []
  const total = data?.total ?? 0
  const pagination = useMemo(
    () => ({ page, pageSize, total, onPageChange: setPage, onPageSizeChange: setPageSize }),
    [page, pageSize, total],
  )

  return (
    <>
      <PageHeader
        title="Gate passes"
        subtitle="Every collection taken from your property, newest first"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh gate passes" />
          </>
        }
      />

      <ServerFiltersBar
        filters={filters}
        onChange={set}
        statusOptions={STATUS_OPTIONS}
        sortOptions={SORT_OPTIONS}
      />
      {isActive ? (
        <p className="fp-filter-scope" role="note">
          Filters are applied by the server across all records, not just this page.
        </p>
      ) : null}

      {truncated ? (
        <p className="fp-inline-warning" role="status">
          Some rows on this page were hidden because the response exceeded the safety limit. Reduce rows per page.
        </p>
      ) : null}

      <FeatureTable
        namespace="gate-passes"
        caption="Gate passes"
        rows={rows}
        loading={loading}
        error={error}
        onRetry={reload}
        serverPagination={pagination}
        getRowId={(row) => row.id}
        getStatus={(row) => row.status}
        getDate={(row) => row.receiving_date}
        searchText={(row) => [row.gate_pass_number, row.received_by, row.status, row.quotation_id]}
        detailTitle={(row) => `Gate pass ${row.gate_pass_number}`}
        renderDetail={(row) => {
          const totals = aggregateNestedItems(row)
          return (
            <div className="fp-detail-grid">
              <div><span>Pass number</span><strong>{row.gate_pass_number}</strong></div>
              <div><span>Collected on</span><strong>{formatDate(row.receiving_date)}</strong></div>
              <div><span>Collected by</span><strong>{row.received_by || '—'}</strong></div>
              {row.quotation_id ? (
                <div><span>Contract</span><strong>{row.quotation_id.slice(-8)}</strong></div>
              ) : null}
              <div><span>Status</span><GatePassStatus status={row.status} /></div>
              <div><span>Pieces</span><strong>{formatNumber(totals.pieces)}</strong></div>
              <div><span>Line items</span><strong>{formatNumber(totals.lines)}</strong></div>
              {Object.entries(totals.categories).map(([category, count]) => (
                <div key={category}><span>{category}</span><strong>{formatNumber(count)}</strong></div>
              ))}
            </div>
          )
        }}
        columns={[
          {
            key: 'number',
            label: 'Gate pass',
            cardLabel: true,
            render: (row) => <TruncatedText value={row.gate_pass_number} max={24} />,
            exportValue: (row) => row.gate_pass_number,
            sortValue: (row) => row.gate_pass_number,
          },
          {
            key: 'received',
            label: 'Collected',
            render: (row) => formatDate(row.receiving_date),
            exportValue: (row) => row.receiving_date,
            sortValue: (row) => row.receiving_date,
          },
          {
            key: 'collected',
            label: 'Collected by',
            optional: true,
            render: (row) => row.received_by || '—',
            exportValue: (row) => row.received_by,
            sortValue: (row) => row.received_by,
          },
          {
            key: 'pieces',
            label: 'Pieces',
            render: (row) => formatNumber(pieces(row.items)),
            exportValue: (row) => pieces(row.items),
            sortValue: (row) => pieces(row.items),
          },
          {
            key: 'status',
            label: 'Status',
            render: (row) => <GatePassStatus status={row.status} />,
            exportValue: (row) => row.status,
            sortValue: (row) => row.status,
          },
        ]}
      />
    </>
  )
}
