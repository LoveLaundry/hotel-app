import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AlertCircle, Printer } from 'lucide-react'
import { formatDate, formatMoney, useQuery } from '../api/hooks'
import { dataApi, idempotentWrite } from '../api/client'
import { isInvoiceOverdue, type Invoice, type InvoiceDetail, type InvoiceDispute } from '../api/invoice-types'
import { formatNumber } from '../features/feature-pack/utils'
import { DataFreshness, FeatureTable, RefreshButton, TruncatedText } from '../features/feature-pack/components'
import { ServerFiltersBar, emptyListCopy, serverListParams, useServerFilters } from '../components/ServerFilters'
import { Notice, PageHeader, StateBox, StatusChip } from '../ui/kit'

/**
 * Invoices are documents that group bills. The Bill page is the raw charge
 * list; this page is the statement the hotel receives, and each bill carries
 * the invoice number that included it.
 */
interface Response {
  total: number
  items: Invoice[]
}

const SORT_OPTIONS = [
  { value: 'created_at', label: 'Newest' },
  { value: 'total_outstanding', label: 'Outstanding' },
  { value: 'total_amount', label: 'Invoice total' },
  { value: 'invoice_no', label: 'Invoice number' },
]

const STATUS_OPTIONS = [
  { value: 'ISSUED', label: 'Issued' },
  { value: 'PARTIALLY_PAID', label: 'Partially paid' },
  { value: 'PAID', label: 'Paid' },
  { value: 'CANCELLED', label: 'Cancelled' },
]

/** Paid / total bar - the quickest read of an invoice's money state. */
function PaymentProgress({
  paid,
  total,
  outstanding,
  currency = 'LKR',
}: {
  paid: number
  total: number
  outstanding: number
  currency?: string
}) {
  const percent = total > 0 ? Math.round(Math.min(1, Math.max(0, paid / total)) * 100) : 0
  const tone = percent >= 100 ? 'is-paid' : percent > 0 ? 'is-partial' : 'is-open'
  return (
    <div className={`fp-pay-progress ${tone}`}>
      <div className="fp-pay-progress__head">
        <span>
          <strong>{formatMoney(paid, currency)}</strong> of {formatMoney(total, currency)} settled
        </span>
        <span>{percent}%</span>
      </div>
      <div
        className="fp-pay-progress__track"
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Invoice payment progress"
      >
        <span style={{ width: `${percent}%` }} />
      </div>
      <p className="fp-pay-progress__foot">
        {outstanding > 0 ? `${formatMoney(outstanding, currency)} outstanding` : 'Fully settled'}
      </p>
    </div>
  )
}

function InvoiceDisputePanel({ invoiceId, hasOpen, onSubmitted }: { invoiceId: string; hasOpen: boolean; onSubmitted?: () => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  if (done) {
    return (
      <Notice tone="success" title="Dispute submitted">
        The laundry team will review it and update the status here.
      </Notice>
    )
  }

  if (!open) {
    return (
      <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)} disabled={hasOpen}>
        <AlertCircle aria-hidden="true" />
        {hasOpen ? 'Dispute already open' : 'Report a problem with this invoice'}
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
        `/client-portal/invoices/${invoiceId}/dispute`,
        { reason: reason.trim(), details: details.trim() || undefined, amount: parsed },
        idempotentWrite(),
      )
      setDone(true)
      onSubmitted?.()
    } catch (caught: unknown) {
      const status = (caught as { response?: { status?: number } })?.response?.status
      setError(
        status === 409
          ? 'An open dispute already exists for this invoice.'
          : status === 404
            ? 'This invoice could not be found.'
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
          placeholder="e.g. Amount differs from our records"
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
        Amount in question <span className="fp-muted">(LKR, optional)</span>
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

function InvoiceDetailBody({ id }: { id: string }) {
  const { data, error, loading, reload } = useQuery<InvoiceDetail>(`/client-portal/invoices/${id}`)
  const disputes = useQuery<{ items?: InvoiceDispute[] }>('/client-portal/disputes', { invoice_id: id })
  const navigate = useNavigate()
  const currency = 'LKR'
  const invoiceDisputes = disputes.data?.items ?? []
  const hasOpenDispute = invoiceDisputes.some((item) => item.status === 'OPEN' || item.status === 'UNDER_REVIEW')
  return (
    <StateBox loading={loading} error={error} onRetry={reload}>
      {data ? (
        <div className="fp-invoice-detail">
          <div className="fp-invoice-detail__actions no-print">
            <button type="button" className="btn btn-secondary" onClick={() => navigate(`/invoices/${id}/print`)}>
              <Printer aria-hidden="true" /> Print invoice
            </button>
          </div>
          <div className="fp-detail-grid">
            <div><span>Invoice</span><strong>{data.invoice_no}</strong></div>
            <div><span>Payment</span><StatusChip status={data.payment_status ?? data.status} /></div>
            <div><span>Document</span><StatusChip status={data.status} /></div>
            <div><span>Dispute</span><strong>{data.has_open_dispute ? 'Open - under review' : 'None'}</strong></div>
            <div><span>Period</span><strong>{formatDate(data.date_from)} – {formatDate(data.date_to)}</strong></div>
            <div><span>Bills</span><strong>{formatNumber(data.bill_count ?? data.bill_ids.length)}</strong></div>
            <div><span>Total</span><strong>{formatMoney(data.total_amount, currency)}</strong></div>
            <div><span>Paid</span><strong>{formatMoney(data.total_paid, currency)}</strong></div>
            <div><span>Outstanding</span><strong>{formatMoney(data.total_outstanding, currency)}</strong></div>
            <div><span>Issued</span><strong>{formatDate(data.created_at)}</strong></div>
            <div>
              <span>Payment terms</span>
              <strong>{isInvoiceOverdue(data) ? 'Overdue - 7 days after issue' : '7 days after issue'}</strong>
            </div>
          </div>

          <PaymentProgress
            paid={data.total_paid}
            total={data.total_amount}
            outstanding={data.total_outstanding}
            currency={currency}
          />

          {data.notes ? <p className="fp-detail-note">{data.notes}</p> : null}

          <h4 className="fp-detail-subheading">Bills in this invoice</h4>
          <div className="fp-invoice-bills">
            {data.bills.map((bill) => (
              <section key={bill.id} className="fp-invoice-bill">
                <div className="fp-invoice-bill__head">
                  <span className="min-w-0">
                    <Link
                      to={`/bills?q=${encodeURIComponent(bill.manual_bill_number || bill.id)}`}
                      className="fp-invoice-bill__link"
                      title="Open this bill"
                    >
                      {bill.manual_bill_number || `BILL-${bill.id.slice(-6).toUpperCase()}`}
                    </Link>
                    <small>{formatDate(bill.created_at)}</small>
                  </span>
                  <span className="text-right">
                    <strong>{formatMoney(bill.grand_total, currency)}</strong>
                    <small>{bill.payment_status ? bill.payment_status.replaceAll('_', ' ') : '—'}</small>
                  </span>
                </div>
                {(bill.items ?? []).length > 0 ? (
                  <ul className="fp-detail-list">
                    {(bill.items ?? []).map((item, index) => (
                      <li key={`${item.item_name}-${index}`}>
                        <span>
                          {item.item_name} × {formatNumber(item.quantity)}
                          {item.piece_count ? ` · ${formatNumber(item.piece_count)} pcs` : ''}
                        </span>
                        <strong>{formatMoney(item.line_total ?? item.unit_price * item.quantity, currency)}</strong>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="fp-detail-note">This bill has no line items recorded.</p>
                )}
              </section>
            ))}
          </div>

          <h4 className="fp-detail-subheading">Payments</h4>
          {(data.payments ?? []).length === 0 ? (
            <p className="fp-detail-note">No payments recorded against this invoice yet.</p>
          ) : (
            <ul className="fp-detail-list">
              {(data.payments ?? []).map((payment) => (
                <li key={payment.id}>
                  <span>
                    {formatDate(payment.payment_date)}
                    {payment.payment_method ? ` · ${payment.payment_method}` : ''}
                    {payment.reference ? ` · ${payment.reference}` : ''}
                    {payment.reversed_at ? ' · reversed' : ''}
                  </span>
                  <strong>{formatMoney(payment.amount, currency)}</strong>
                </li>
              ))}
            </ul>
          )}

          {invoiceDisputes.length > 0 ? (
            <div className="fp-disputes">
              <h4 className="fp-detail-subheading">Disputes</h4>
              <ul className="fp-detail-list">
                {invoiceDisputes.map((item) => (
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
              {invoiceDisputes
                .filter((item) => item.resolution_note)
                .map((item) => (
                  <p key={`${item.id}-note`} className="fp-detail-note">
                    Resolution: {item.resolution_note}
                  </p>
                ))}
            </div>
          ) : null}

          <InvoiceDisputePanel invoiceId={id} hasOpen={hasOpenDispute} onSubmitted={() => disputes.reload()} />
        </div>
      ) : null}
    </StateBox>
  )
}

export function InvoicesPage() {
  const [searchParams] = useSearchParams()
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(25)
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
    () => serverListParams(settled, { skip: page * pageSize, limit: pageSize }, { statusParam: 'payment_status' }),
    [settled, page, pageSize],
  )
  const { data, error, loading, updating, lastUpdated, truncated, reload } = useQuery<Response>(
    '/client-portal/invoices',
    params,
  )
  const rows = data?.items ?? []
  const total = data?.total ?? 0
  const insights = useMemo(
    () =>
      rows.reduce(
        (acc, row) => ({
          outstanding: acc.outstanding + (row.total_outstanding ?? 0),
          paid: acc.paid + (row.total_paid ?? 0),
          partially: acc.partially + ((row.payment_status ?? '').toUpperCase() === 'PARTIALLY_PAID' ? 1 : 0),
        }),
        { outstanding: 0, paid: 0, partially: 0 },
      ),
    [rows],
  )
  const pagination = useMemo(
    () => ({ page, pageSize, total, onPageChange: setPage, onPageSizeChange: setPageSize }),
    [page, pageSize, total],
  )
  const empty = emptyListCopy({
    filtersActive: isActive,
    empty: {
      title: 'No invoices yet',
      detail: 'Invoices appear here once your laundry groups bills into one.',
    },
    filtered: {
      title: 'No invoices match these filters',
      detail: 'Clear or widen the search and payment status to see more invoices.',
    },
  })

  return (
    <>
      <PageHeader
        title="Invoices"
        subtitle="Statement documents that group your bills"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh invoices" />
          </>
        }
      />

      <ServerFiltersBar
        filters={filters}
        onChange={set}
        statusOptions={STATUS_OPTIONS}
        sortOptions={SORT_OPTIONS}
        showDates={false}
      />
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
          <span><strong>{rows.length}</strong> invoices on this page</span>
          <span><strong>{formatMoney(insights.outstanding, 'LKR')}</strong> outstanding</span>
          <span><strong>{formatMoney(insights.paid, 'LKR')}</strong> paid</span>
          <span><strong>{insights.partially}</strong> partially paid</span>
        </div>
      ) : null}

      {truncated ? (
        <p className="fp-inline-warning" role="status">
          Some rows on this page were hidden because the response exceeded the safety limit. Reduce rows per page.
        </p>
      ) : null}

      <FeatureTable
        namespace="invoices"
        caption="Invoices"
        rows={rows}
        loading={loading}
        error={error}
        onRetry={reload}
        serverPagination={pagination}
        getRowId={(row) => row.id}
        getStatus={(row) => row.payment_status ?? row.status}
        getDate={(row) => row.created_at}
        searchText={(row) => [row.invoice_no, row.status, row.created_at, row.notes]}
        detailTitle={(row) => `Invoice ${row.invoice_no}`}
        renderDetail={(row) => <InvoiceDetailBody id={row.id} />}
        emptyTitle={empty.title}
        emptyDetail={empty.detail}
        columns={[
          {
            key: 'number',
            label: 'Invoice',
            cardLabel: true,
            render: (row) => (
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <TruncatedText value={row.invoice_no} max={24} />
                {row.has_open_dispute ? (
                  <span className="chip chip-warning" title="An open dispute is under review">Dispute</span>
                ) : null}
              </span>
            ),
            exportValue: (row) => row.invoice_no,
            sortValue: (row) => row.invoice_no,
          },
          {
            key: 'date',
            label: 'Issued',
            render: (row) => formatDate(row.created_at),
            exportValue: (row) => row.created_at,
            sortValue: (row) => row.created_at,
          },
          {
            key: 'bills',
            label: 'Bills',
            render: (row) => formatNumber(row.bill_count ?? row.bill_ids.length),
            exportValue: (row) => row.bill_count ?? row.bill_ids.length,
            sortValue: (row) => row.bill_count ?? row.bill_ids.length,
          },
          {
            key: 'total',
            label: 'Total',
            render: (row) => formatMoney(row.total_amount, 'LKR'),
            exportValue: (row) => row.total_amount,
            sortValue: (row) => row.total_amount,
          },
          {
            key: 'outstanding',
            label: 'Outstanding',
            render: (row) => <strong>{formatMoney(row.total_outstanding, 'LKR')}</strong>,
            exportValue: (row) => row.total_outstanding,
            sortValue: (row) => row.total_outstanding,
          },
          {
            key: 'status',
            label: 'Payment',
            render: (row) => (
              <span className="inline-flex items-center gap-1.5">
                <StatusChip status={row.payment_status ?? row.status} />
                {isInvoiceOverdue(row) ? (
                  <span className="chip chip-danger" title={`Due ${7} days after issue`}>Overdue</span>
                ) : null}
              </span>
            ),
            exportValue: (row) => row.payment_status ?? row.status,
            sortValue: (row) => row.payment_status ?? row.status,
          },
        ]}
      />
    </>
  )
}
