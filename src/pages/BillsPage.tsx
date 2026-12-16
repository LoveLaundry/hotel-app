import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertCircle, Printer } from 'lucide-react'
import { dataApi, idempotentWrite } from '../api/client'
import { formatDate, formatMoney, useQuery } from '../api/hooks'
import { aggregateNestedItems, formatNumber, normalizeItems } from '../features/feature-pack/utils'
import {
  DataFreshness,
  FeatureTable,
  RefreshButton,
  SkeletonRows,
  TruncatedText,
} from '../features/feature-pack/components'
import { ServerFiltersBar, serverListParams, useServerFilters } from '../components/ServerFilters'
import { Notice, PageHeader, StateBox, StatusChip } from '../ui/kit'

interface Bill {
  id: string
  manual_bill_number: string | null
  quotation_title: string | null
  quotation_id?: string | null
  hotel_id?: string | null
  created_at: string
  grand_total: number
  paid_amount: number
  balance: number
  payment_status: string
  invoice_id?: string | null
  invoice_no?: string | null
  invoice_payment_status?: string | null
  invoiced_at?: string | null
  has_open_dispute?: boolean
}

interface Response {
  total: number
  currency?: string
  items: Bill[]
}

interface PaymentRecord {
  id: string
  amount: number
  payment_date: string
  payment_method?: string | null
  reference?: string | null
  status?: string | null
  notes?: string | null
}

interface BillDetail extends Bill {
  currency?: string
  items: Array<Record<string, unknown>>
  total_amount?: number
  discounts: number
  transport_fee: number
  taxes: number
  additional_charges: number
  notes: string | null
  quotation_id?: string | null
  hotel_id?: string | null
  payments?: PaymentRecord[]
}

interface Dispute {
  id: string
  bill_id: string
  reason: string
  details?: string | null
  amount?: number | null
  status: string
  resolution_note?: string | null
  created_at: string
}

function DetailRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="fp-detail-row">
      <span>{label}</span>
      <strong className={strong ? 'is-strong' : undefined}>{value}</strong>
    </div>
  )
}

function BillDisputePanel({ billId, currency, hasOpen, onSubmitted }: { billId: string; currency?: string; hasOpen: boolean; onSubmitted?: () => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  if (done) {
    return (
      <Notice tone="success" title="Dispute submitted">
        {done} The laundry team will review it and update the status here.
      </Notice>
    )
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)} disabled={hasOpen}>
        <AlertCircle aria-hidden="true" />
        {hasOpen ? 'Dispute already open' : 'Report a problem with this bill'}
      </button>
    )
  }

  async function submit() {
    if (busy || reason.trim().length < 3) return
    setBusy(true)
    setError(null)
    try {
      const parsed = amount.trim() === '' ? undefined : Number(amount)
      if (parsed !== undefined && (!Number.isFinite(parsed) || parsed < 0)) {
        setError('Amount must be a positive number.')
        return
      }
      await dataApi.post(
        `/client-portal/bills/${billId}/dispute`,
        {
          reason: reason.trim(),
          details: details.trim() || undefined,
          amount: parsed,
        },
        idempotentWrite(),
      )
      setDone('Your dispute was recorded.')
      onSubmitted?.()
    } catch (caught: unknown) {
      const status = (caught as { response?: { status?: number } })?.response?.status
      setError(
        status === 409
          ? 'An open dispute already exists for this bill.'
          : status === 404
            ? 'This bill could not be found.'
            : 'The dispute could not be submitted. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      className="fp-dispute-form"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      <h4>Report a problem</h4>
      <label>
        What is wrong?
        <input
          className="field-input"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={120}
          required
          placeholder="e.g. Double-charged transport"
        />
      </label>
      <label>
        Details <span className="fp-muted">(optional)</span>
        <textarea
          className="field-input"
          value={details}
          onChange={(event) => setDetails(event.target.value)}
          maxLength={4000}
          rows={3}
        />
      </label>
      <label>
        Amount in question <span className="fp-muted">({currency ?? 'LKR'}, optional)</span>
        <input
          className="field-input"
          type="number"
          min="0"
          step="0.01"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
      </label>
      {error ? <Notice tone="danger" title="Could not submit">{error}</Notice> : null}
      <div className="fp-dialog-actions">
        <button type="submit" className="btn btn-primary" disabled={busy || reason.trim().length < 3}>
          {busy ? 'Submitting…' : 'Submit dispute'}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  )
}

function BillDetailBody({ id }: { id: string }) {
  const { data, error, loading, reload } = useQuery<BillDetail>(`/client-portal/bills/${id}`)
  const disputes = useQuery<{ items?: Dispute[] }>('/client-portal/disputes', { limit: 50 })
  const currency = data?.currency
  const billDisputes = (disputes.data?.items ?? []).filter((item) => item.bill_id === id)
  const openDispute = billDisputes.some((item) => item.status === 'OPEN' || item.status === 'UNDER_REVIEW')
  return (
    <StateBox loading={loading} error={error} onRetry={reload}>
      {loading ? <SkeletonRows columns={2} rows={6} /> : data ? (
        <div className="fp-invoice-detail">
          <div className="fp-invoice-detail__actions no-print">
            <button type="button" className="btn btn-secondary" onClick={() => window.print()}>
              <Printer aria-hidden="true" />
              Print invoice
            </button>
          </div>
          <div className="fp-detail-grid">
            <div><span>Invoice</span><strong>{data.manual_bill_number || data.quotation_title || data.id}</strong></div>
            <div><span>Date</span><strong>{formatDate(data.created_at)}</strong></div>
            <div><span>Status</span><StatusChip status={data.payment_status} /></div>
            <div><span>Balance</span><strong>{formatMoney(data.balance, currency)}</strong></div>
          </div>
          <div className="fp-detail-rows">
            {data.quotation_id ? <DetailRow label="Contract" value={data.quotation_id} /> : null}
            <DetailRow label="Invoice" value={data.invoice_no || 'Not invoiced'} />
            {data.invoice_no ? (
              <DetailRow
                label="Invoice payment"
                value={(data.invoice_payment_status ?? 'ISSUED').replaceAll('_', ' ').toLowerCase()}
              />
            ) : null}
            <DetailRow label="Dispute" value={data.has_open_dispute ? 'Open - under review' : 'None'} />
            {data.invoiced_at ? <DetailRow label="Invoiced on" value={formatDate(data.invoiced_at)} /> : null}
            <DetailRow label="Subtotal" value={formatMoney(data.total_amount ?? data.grand_total, currency)} />
            <DetailRow label="Discounts" value={formatMoney(-(data.discounts ?? 0), currency)} />
            <DetailRow label="Transport" value={formatMoney(data.transport_fee ?? 0, currency)} />
            <DetailRow label="Taxes" value={formatMoney(data.taxes ?? 0, currency)} />
            <DetailRow label="Additional charges" value={formatMoney(data.additional_charges ?? 0, currency)} />
            <DetailRow label="Grand total" value={formatMoney(data.grand_total, currency)} strong />
            <DetailRow label="Paid" value={formatMoney(data.paid_amount, currency)} />
            <DetailRow label="Balance" value={formatMoney(data.balance, currency)} strong />
          </div>
          <p className="fp-detail-note">Line items: {formatNumber(aggregateNestedItems(data).lines)} · Pieces: {formatNumber(aggregateNestedItems(data).pieces)}</p>
          {normalizeItems(data.items).length > 0 ? (
            <ul className="fp-detail-list">
              {normalizeItems<Record<string, unknown>>(data.items).map((item, index) => (
                <li key={`${String(item.id ?? index)}`}>
                  <span>{String(item.description ?? item.item_type ?? `Line ${index + 1}`)}</span>
                  <strong>{String(item.qty ?? item.quantity ?? item.client_qty ?? '—')}</strong>
                </li>
              ))}
            </ul>
          ) : null}
          {data.notes ? <p className="fp-detail-note">{data.notes}</p> : null}

          <h4 className="fp-detail-subheading">Payment history</h4>
          {normalizeItems<PaymentRecord>(data.payments).length > 0 ? (
            <ul className="fp-detail-list">
              {normalizeItems<PaymentRecord>(data.payments).map((payment) => (
                <li key={payment.id}>
                  <span>
                    {formatDate(payment.payment_date)}
                    {payment.payment_method ? ` · ${payment.payment_method}` : ''}
                    {payment.reference ? ` · ${payment.reference}` : ''}
                  </span>
                  <strong>{formatMoney(payment.amount, currency)}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p className="fp-detail-note">No payments recorded against this invoice yet.</p>
          )}

          {billDisputes.length > 0 ? (
            <div className="fp-disputes">
              <h4 className="fp-detail-subheading">Disputes</h4>
              <ul className="fp-detail-list">
                {billDisputes.map((item) => (
                  <li key={item.id}>
                    <span>
                      {item.reason}
                      {item.amount != null ? ` · ${formatMoney(item.amount, currency)}` : ''}
                      {' · '}
                      <StatusChip status={item.status} />
                    </span>
                    <strong>{formatDate(item.created_at)}</strong>
                  </li>
                ))}
              </ul>
              {billDisputes.filter((item) => item.resolution_note).map((item) => (
                <p key={`${item.id}-note`} className="fp-detail-note">
                  Resolution: {item.resolution_note}
                </p>
              ))}
            </div>
          ) : null}

          <BillDisputePanel billId={id} currency={currency} hasOpen={openDispute} onSubmitted={() => disputes.reload()} />
        </div>
      ) : null}
    </StateBox>
  )
}

const STATUS_OPTIONS = [
  { value: 'DRAFT', label: 'Draft' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'ISSUED', label: 'Issued' },
  { value: 'PARTIALLY_PAID', label: 'Partially paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

const SORT_OPTIONS = [
  { value: 'created_at', label: 'Invoice date' },
  { value: 'grand_total', label: 'Total' },
  { value: 'paid_amount', label: 'Paid' },
  { value: 'payment_status', label: 'Status' },
  { value: 'manual_bill_number', label: 'Invoice number' },
]

export function BillsPage() {
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)
  const [searchParams] = useSearchParams()
  const [invoicedFilter, setInvoicedFilter] = useState<'all' | 'invoiced' | 'uninvoiced'>(() => {
    const value = searchParams.get('invoiced')
    return value === 'true' ? 'invoiced' : value === 'false' ? 'uninvoiced' : 'all'
  })
  const { filters, settled, set: setFilter, isActive } = useServerFilters({
    q: searchParams.get('q') ?? '',
  })
  const set = (patch: Parameters<typeof setFilter>[0]) => {
    setFilter(patch)
    setPage(0)
  }
  const params = useMemo(
    () => ({
      ...serverListParams(settled, { skip: page * pageSize, limit: pageSize }, { statusParam: 'payment_status' }),
      ...(invoicedFilter === 'all' ? {} : { invoiced: invoicedFilter === 'invoiced' ? 'true' : 'false' }),
    }),
    [settled, page, pageSize, invoicedFilter],
  )
  const { data, error, loading, updating, lastUpdated, truncated, reload } = useQuery<Response>(
    '/client-portal/bills',
    params,
  )
  const rows = data?.items ?? []
  const total = data?.total ?? 0
  const currency = data?.currency
  const pagination = useMemo(
    () => ({ page, pageSize, total, onPageChange: setPage, onPageSizeChange: setPageSize }),
    [page, pageSize, total],
  )

  return (
    <>
      <PageHeader
        title="Bills"
        subtitle="Charges from your laundry, and whether they are invoiced"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh bills" />
          </>
        }
      />

      <ServerFiltersBar
        filters={filters}
        onChange={set}
        statusOptions={STATUS_OPTIONS}
        sortOptions={SORT_OPTIONS}
        statusParamLabel="Payment status"
      />
      <div className="fp-chip-row" role="group" aria-label="Invoice state">
        {(
          [
            ['all', 'All bills'],
            ['invoiced', 'Invoiced'],
            ['uninvoiced', 'Not invoiced'],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={invoicedFilter === value}
            className={`fp-chip-toggle${invoicedFilter === value ? ' is-active' : ''}`}
            onClick={() => {
              setInvoicedFilter(value)
              setPage(0)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {isActive || invoicedFilter !== 'all' ? (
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
        namespace="bills"
        caption="Bills"
        rows={rows}
        loading={loading}
        error={error}
        onRetry={reload}
        serverPagination={pagination}
        getRowId={(row) => row.id}
        getStatus={(row) => row.payment_status}
        getDate={(row) => row.created_at}
        searchText={(row) => [row.manual_bill_number, row.quotation_title, row.quotation_id, row.payment_status, row.balance]}
        detailTitle={(row) => `Invoice ${row.manual_bill_number || row.quotation_title || row.id.slice(-6)}`}
        renderDetail={(row) => <BillDetailBody id={row.id} />}
        columns={[
          {
            key: 'bill',
            label: 'Bill',
            cardLabel: true,
            render: (row) => (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <TruncatedText value={row.manual_bill_number || row.quotation_title || row.id.slice(-6)} max={22} />
                {row.has_open_dispute ? (
                  <span className="chip chip-warning" title="An open dispute is under review">Dispute</span>
                ) : null}
              </span>
            ),
            exportValue: (row) => row.manual_bill_number || row.quotation_title || row.id,
            sortValue: (row) => row.manual_bill_number || row.quotation_title || row.id,
          },
          {
            key: 'contract',
            label: 'Contract',
            optional: true,
            render: (row) => <TruncatedText value={row.quotation_id ? row.quotation_id.slice(-8) : '—'} max={12} />,
            exportValue: (row) => row.quotation_id,
            sortValue: (row) => row.quotation_id,
          },
          {
            key: 'date',
            label: 'Date',
            render: (row) => formatDate(row.created_at),
            exportValue: (row) => row.created_at,
            sortValue: (row) => row.created_at,
          },
          {
            key: 'total',
            label: 'Total',
            render: (row) => formatMoney(row.grand_total, currency),
            exportValue: (row) => row.grand_total,
            sortValue: (row) => row.grand_total,
          },
          {
            key: 'paid',
            label: 'Paid',
            optional: true,
            render: (row) => formatMoney(row.paid_amount, currency),
            exportValue: (row) => row.paid_amount,
            sortValue: (row) => row.paid_amount,
          },
          {
            key: 'balance',
            label: 'Balance',
            render: (row) => <strong>{formatMoney(row.balance, currency)}</strong>,
            exportValue: (row) => row.balance,
            sortValue: (row) => row.balance,
          },
          {
            key: 'status',
            label: 'Status',
            render: (row) => <StatusChip status={row.payment_status} />,
            exportValue: (row) => row.payment_status,
            sortValue: (row) => row.payment_status,
          },
          {
            key: 'invoice',
            label: 'Invoice',
            render: (row) => {
              if (!row.invoice_no) return <span className="chip">Not invoiced</span>
              const state = (row.invoice_payment_status ?? 'ISSUED').toUpperCase()
              const tone =
                state === 'PAID' ? 'chip chip-positive' : state === 'PARTIALLY_PAID' ? 'chip chip-warning' : 'chip'
              const label =
                state === 'PAID' ? 'Invoiced · paid' : state === 'PARTIALLY_PAID' ? 'Invoiced · partial' : 'Invoiced'
              return (
                <Link
                  to={`/invoices?q=${encodeURIComponent(row.invoice_no)}`}
                  className={`${tone} fp-chip-link`}
                  title={`Invoice ${row.invoice_no} · ${state.replaceAll('_', ' ').toLowerCase()}`}
                >
                  {label}
                </Link>
              )
            },
            exportValue: (row) => row.invoice_no ?? '',
            sortValue: (row) => row.invoice_no ?? '',
          },
        ]}
      />
    </>
  )
}
