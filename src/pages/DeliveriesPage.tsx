import { useMemo, useState } from 'react'
import { formatDate, useQuery } from '../api/hooks'
import { aggregateNestedItems, formatNumber, normalizeItems, pieces } from '../features/feature-pack/utils'
import {
  DataFreshness,
  FeatureTable,
  RefreshButton,
  TruncatedText,
} from '../features/feature-pack/components'
import { ServerFiltersBar, serverListParams, useServerFilters } from '../components/ServerFilters'
import { PageHeader, StatusChip } from '../ui/kit'

interface Delivery {
  id: string
  delivery_date: string
  delivered_by: string
  received_by: string
  status: string
  items: unknown[]
  corrections: unknown[]
}

interface Response {
  total: number
  items: Delivery[]
}

const STATUS_OPTIONS = [
  { value: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  { value: 'DELIVERED', label: 'Delivered' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

const SORT_OPTIONS = [
  { value: 'delivery_date', label: 'Delivery date' },
  { value: 'status', label: 'Status' },
  { value: 'delivered_by', label: 'Delivered by' },
]

export function DeliveriesPage() {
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
    '/client-portal/deliveries',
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
        title="Deliveries"
        subtitle="What came back, and whether anything was short"
      />

      <div className="fp-table-toolbar fp-toolbar-separated">
        <DataFreshness at={lastUpdated} loading={updating} />
        <RefreshButton onRefresh={reload} label="Refresh deliveries" />
      </div>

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
        namespace="deliveries"
        caption="Deliveries"
        rows={rows}
        loading={loading}
        error={error}
        onRetry={reload}
        serverPagination={pagination}
        getRowId={(row) => row.id}
        getStatus={(row) => row.status}
        getDate={(row) => row.delivery_date}
        searchText={(row) => [row.delivered_by, row.received_by, row.status, row.delivery_date]}
        detailTitle={(row) => `Delivery ${formatDate(row.delivery_date)}`}
        renderDetail={(row) => {
          const totals = aggregateNestedItems(row)
          const corrections = normalizeItems<Record<string, unknown>>(row.corrections)
          return (
            <div className="fp-detail-grid">
              <div><span>Delivered</span><strong>{formatDate(row.delivery_date)}</strong></div>
              <div><span>Handed over by</span><strong>{row.delivered_by || '—'}</strong></div>
              <div><span>Signed for by</span><strong>{row.received_by || '—'}</strong></div>
              <div><span>Status</span><StatusChip status={row.status} /></div>
              <div><span>Pieces</span><strong>{formatNumber(totals.pieces)}</strong></div>
              <div><span>Corrections</span><strong>{formatNumber(corrections.length)}</strong></div>
              {corrections.map((correction, index) => (
                <div key={`${String(correction.id ?? index)}`} className="fp-detail-wide">
                  <span>Correction {index + 1}</span>
                  <strong>{String(correction.note ?? correction.reason ?? correction.status ?? 'Recorded')}</strong>
                </div>
              ))}
            </div>
          )
        }}
        columns={[
          {
            key: 'date',
            label: 'Delivered',
            cardLabel: true,
            render: (row) => formatDate(row.delivery_date),
            exportValue: (row) => row.delivery_date,
            sortValue: (row) => row.delivery_date,
          },
          {
            key: 'pieces',
            label: 'Pieces',
            render: (row) => formatNumber(pieces(row.items)),
            exportValue: (row) => pieces(row.items),
            sortValue: (row) => pieces(row.items),
          },
          {
            key: 'handed',
            label: 'Handed over by',
            optional: true,
            render: (row) => <TruncatedText value={row.delivered_by || '—'} max={22} />,
            exportValue: (row) => row.delivered_by,
            sortValue: (row) => row.delivered_by,
          },
          {
            key: 'signed',
            label: 'Signed for by',
            optional: true,
            render: (row) => <TruncatedText value={row.received_by || '—'} max={22} />,
            exportValue: (row) => row.received_by,
            sortValue: (row) => row.received_by,
          },
          {
            key: 'corrections',
            label: 'Corrections',
            render: (row) => {
              const count = normalizeItems(row.corrections).length
              return count > 0 ? <span className="fp-count-warning">{count}</span> : <span className="text-slate-400">—</span>
            },
            exportValue: (row) => normalizeItems(row.corrections).length,
            sortValue: (row) => normalizeItems(row.corrections).length,
          },
          {
            key: 'status',
            label: 'Status',
            render: (row) => <StatusChip status={row.status} />,
            exportValue: (row) => row.status,
            sortValue: (row) => row.status,
          },
        ]}
      />
    </>
  )
}
