import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { formatDate, useQuery } from '../api/hooks'
import { aggregateNestedItems, formatNumber, normalizeItems, pieces } from '../features/feature-pack/utils'
import {
  DataFreshness,
  FeatureTable,
  RefreshButton,
  TruncatedText,
} from '../features/feature-pack/components'
import { ServerFiltersBar, emptyListCopy, serverListParams, useServerFilters } from '../components/ServerFilters'
import { LinenHandoffs } from '../components/LinenHandoffs'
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

/**
 * The hotel receives these deliveries; the laundry sends them. The status
 * vocabulary is therefore written from the hotel's side of the counter:
 * DELIVERED means the hotel has received the linen, not that the hotel
 * delivered anything.
 */
const DELIVERY_STATUS: Record<string, { label: string; tone: string }> = {
  OUT_FOR_DELIVERY: { label: 'On the way', tone: 'chip chip-warning' },
  DELIVERED: { label: 'Received by hotel', tone: 'chip chip-positive' },
  CANCELLED: { label: 'Cancelled', tone: 'chip chip-danger' },
  DRAFT: { label: 'Draft', tone: 'chip' },
}

function DeliveryStatus({ status }: { status: string }) {
  const meta = DELIVERY_STATUS[(status ?? '').toUpperCase()]
  return meta ? <span className={meta.tone}>{meta.label}</span> : <StatusChip status={status} />
}

const STATUS_OPTIONS = [
  { value: 'OUT_FOR_DELIVERY', label: 'On the way' },
  { value: 'DELIVERED', label: 'Received by hotel' },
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
  const [searchParams] = useSearchParams()
  const { filters, settled, set: setFilter, reset, isActive } = useServerFilters({ q: searchParams.get('q') ?? '' })
  const set = (patch: Parameters<typeof setFilter>[0]) => {
    setFilter(patch)
    setPage(0)
  }
  const clearFilters = () => {
    reset()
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
  const empty = emptyListCopy({
    filtersActive: isActive,
    empty: {
      title: 'No records yet',
      detail: 'Records will appear here once they are available.',
    },
    filtered: {
      title: 'No deliveries match these filters',
      detail: 'Clear or widen the search, status and date range to see more deliveries.',
    },
  })

  return (
    <>
      <PageHeader
        title="Incoming deliveries"
        subtitle="Laundry deliveries to your property, and whether anything was short"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh deliveries" />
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
          Filters are applied by the server across all records, not just this page.{' '}
          <button type="button" className="link-button" onClick={clearFilters}>
            Clear filters
          </button>
        </p>
      ) : null}

      {truncated ? (
        <p className="fp-inline-warning" role="status">
          Some rows on this page were hidden because the response exceeded the safety limit. Reduce rows per page.
        </p>
      ) : null}

      <FeatureTable
        namespace="deliveries"
        caption="Incoming deliveries"
        rows={rows}
        loading={loading}
        error={error}
        onRetry={reload}
        serverPagination={pagination}
        emptyTitle={empty.title}
        emptyDetail={empty.detail}
        getRowId={(row) => row.id}
        getStatus={(row) => row.status}
        getDate={(row) => row.delivery_date}
        searchText={(row) => [row.delivered_by, row.received_by, row.status, row.delivery_date]}
        detailTitle={(row) => `Incoming delivery ${formatDate(row.delivery_date)}`}
        renderDetail={(row) => {
          const totals = aggregateNestedItems(row)
          const corrections = normalizeItems<Record<string, unknown>>(row.corrections)
          const deliveredItems = normalizeItems<Record<string, unknown>>(row.items)
          return (
            <div className="fp-detail-grid">
              <div><span>Received on</span><strong>{formatDate(row.delivery_date)}</strong></div>
              <div><span>Delivered by (laundry)</span><strong>{row.delivered_by || '—'}</strong></div>
              <div><span>Received by (hotel)</span><strong>{row.received_by || '—'}</strong></div>
              <div><span>Status</span><DeliveryStatus status={row.status} /></div>
              <div><span>Pieces</span><strong>{formatNumber(totals.pieces)}</strong></div>
              <div><span>Corrections</span><strong>{formatNumber(corrections.length)}</strong></div>
              {deliveredItems.length > 0 ? (
                <div className="fp-detail-wide">
                  <span>Delivered items</span>
                  <ul className="fp-detail-list">
                    {deliveredItems.map((item, index) => {
                      const qty = Number(item.quantity ?? item.delivered_qty ?? item.qty ?? 0) || 0
                      const label = [item.item_name ?? 'Item', item.specification].filter(Boolean).join(' · ')
                      return (
                        <li key={`${label}-${index}`}>
                          <span>{String(label)}</span>
                          <strong>{formatNumber(qty)} {String(item.unit ?? '')}</strong>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ) : null}
              {corrections.map((correction, index) => (
                <div key={`${String(correction.id ?? index)}`} className="fp-detail-wide fp-detail-correction">
                  <span>Correction {index + 1}</span>
                  <strong>{String(correction.note ?? correction.reason ?? correction.status ?? 'Recorded')}</strong>
                </div>
              ))}
              <LinenHandoffs deliveryId={row.id} />
            </div>
          )
        }}
        columns={[
          {
            key: 'date',
            label: 'Received',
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
            label: 'Delivered by',
            optional: true,
            render: (row) => <TruncatedText value={row.delivered_by || '—'} max={22} />,
            exportValue: (row) => row.delivered_by,
            sortValue: (row) => row.delivered_by,
          },
          {
            key: 'signed',
            label: 'Received by',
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
            render: (row) => <DeliveryStatus status={row.status} />,
            exportValue: (row) => row.status,
            sortValue: (row) => row.status,
          },
        ]}
      />
    </>
  )
}
