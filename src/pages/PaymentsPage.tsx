import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { formatDate, formatMoney, useQuery } from '../api/hooks'
import { DataFreshness, FeatureTable, RefreshButton, TruncatedText } from '../features/feature-pack/components'
import { ServerFiltersBar, emptyListCopy, serverListParams, useServerFilters } from '../components/ServerFilters'
import { PageHeader, StatusChip } from '../ui/kit'

/** One receipt recorded by the laundry against a bill of this hotel. */
interface Payment {
  id: string
  bill_id: string
  bill_number?: string | null
  invoice_no?: string | null
  amount: number
  payment_date: string
  payment_method?: string | null
  reference?: string | null
  status?: string | null
  reversed_at?: string | null
}

interface Response {
  total: number
  items: Payment[]
}

export function PaymentsPage() {
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)
  const [searchParams] = useSearchParams()
  const { filters, settled, set: setFilter, reset, isActive } = useServerFilters({
    q: searchParams.get('q') ?? '',
  })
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
    '/client-portal/payments',
    params,
  )
  const rows = data?.items ?? []
  const total = data?.total ?? 0
  const pagination = useMemo(
    () => ({ page, pageSize, total, onPageChange: setPage, onPageSizeChange: setPageSize }),
    [page, pageSize, total],
  )
  const pageTotal = rows.reduce((sum, row) => sum + (row.reversed_at ? 0 : row.amount), 0)
  const empty = emptyListCopy({
    filtersActive: isActive,
    empty: {
      title: 'No payments recorded',
      detail: 'Receipts recorded against your bills appear here.',
    },
    filtered: {
      title: 'No payments match these filters',
      detail: 'Clear or widen the search and date range to see more receipts.',
    },
  })

  return (
    <>
      <PageHeader
        title="Payments"
        subtitle="Receipts recorded against your bills"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh payments" />
          </>
        }
      />

      <ServerFiltersBar filters={filters} onChange={set} showSort={false} />
      {isActive ? (
        <p className="fp-filter-scope" role="note">
          Filters are applied by the server across all records, not just this page.{' '}
          <button type="button" className="link-button" onClick={clearFilters}>
            Clear filters
          </button>
        </p>
      ) : null}

      {rows.length > 0 ? (
        <div className="fp-list-insights" role="status">
          <span><strong>{rows.length}</strong> receipts on this page</span>
          <span><strong>{formatMoney(pageTotal)}</strong> received</span>
        </div>
      ) : null}

      {truncated ? (
        <p className="fp-inline-warning" role="status">
          Some rows on this page were hidden because the response exceeded the safety limit. Reduce rows per page.
        </p>
      ) : null}

      <FeatureTable
        namespace="payments"
        caption="Payments"
        rows={rows}
        loading={loading}
        error={error}
        onRetry={reload}
        serverPagination={pagination}
        getRowId={(row) => row.id}
        getStatus={(row) => row.status ?? ''}
        getDate={(row) => row.payment_date}
        searchText={(row) => [row.bill_number, row.invoice_no, row.reference, row.payment_method]}
        detailTitle={(row) => `Receipt ${formatDate(row.payment_date)}`}
        renderDetail={(row) => (
          <div className="fp-detail-grid">
            <div><span>Received</span><strong>{formatDate(row.payment_date)}</strong></div>
            <div><span>Amount</span><strong>{formatMoney(row.amount)}</strong></div>
            <div><span>Method</span><strong>{row.payment_method ?? '—'}</strong></div>
            <div><span>Reference</span><strong>{row.reference ?? '—'}</strong></div>
            <div>
              <span>Bill</span>
              <strong>
                <Link to={`/bills?q=${encodeURIComponent(row.bill_number ?? row.bill_id)}`} className="text-link">
                  {row.bill_number ?? row.bill_id.slice(-8)}
                </Link>
              </strong>
            </div>
            <div>
              <span>Invoice</span>
              <strong>
                {row.invoice_no ? (
                  <Link to={`/invoices?q=${encodeURIComponent(row.invoice_no)}`} className="text-link">
                    {row.invoice_no}
                  </Link>
                ) : (
                  'Not invoiced'
                )}
              </strong>
            </div>
            <div><span>Status</span><StatusChip status={row.status ?? 'CONFIRMED'} /></div>
            {row.reversed_at ? <div><span>Reversed</span><strong>{formatDate(row.reversed_at)}</strong></div> : null}
          </div>
        )}
        emptyTitle={empty.title}
        emptyDetail={empty.detail}
        columns={[
          {
            key: 'date',
            label: 'Received',
            cardLabel: true,
            render: (row) => formatDate(row.payment_date),
            exportValue: (row) => row.payment_date,
            sortValue: (row) => row.payment_date,
          },
          {
            key: 'amount',
            label: 'Amount',
            render: (row) => <strong>{formatMoney(row.amount)}</strong>,
            exportValue: (row) => row.amount,
            sortValue: (row) => row.amount,
          },
          {
            key: 'method',
            label: 'Method',
            render: (row) => row.payment_method ?? '—',
            exportValue: (row) => row.payment_method ?? '',
            sortValue: (row) => row.payment_method ?? '',
          },
          {
            key: 'reference',
            label: 'Reference',
            optional: true,
            render: (row) => <TruncatedText value={row.reference ?? '—'} max={20} />,
            exportValue: (row) => row.reference ?? '',
            sortValue: (row) => row.reference ?? '',
          },
          {
            key: 'bill',
            label: 'Bill',
            optional: true,
            render: (row) => (
              <Link
                to={`/bills?q=${encodeURIComponent(row.bill_number ?? row.bill_id)}`}
                className="text-link"
                title="Open this bill"
              >
                <TruncatedText value={row.bill_number ?? row.bill_id.slice(-8)} max={18} />
              </Link>
            ),
            exportValue: (row) => row.bill_number ?? row.bill_id,
            sortValue: (row) => row.bill_number ?? row.bill_id,
          },
          {
            key: 'invoice',
            label: 'Invoice',
            render: (row) =>
              row.invoice_no ? (
                <Link
                  to={`/invoices?q=${encodeURIComponent(row.invoice_no)}`}
                  className="chip chip-positive fp-chip-link"
                  title={`Open invoice ${row.invoice_no}`}
                >
                  Invoiced
                </Link>
              ) : (
                <span className="chip">Not invoiced</span>
              ),
            exportValue: (row) => row.invoice_no ?? '',
            sortValue: (row) => row.invoice_no ?? '',
          },
          {
            key: 'status',
            label: 'Status',
            render: (row) => <StatusChip status={row.status ?? 'CONFIRMED'} />,
            exportValue: (row) => row.status ?? 'CONFIRMED',
            sortValue: (row) => row.status ?? 'CONFIRMED',
          },
        ]}
      />
    </>
  )
}
