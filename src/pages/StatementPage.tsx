import { useMemo, useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { formatDate, formatMoney, useQuery } from '../api/hooks'
import { DataFreshness, RefreshButton } from '../features/feature-pack/components'
import { csvCell, downloadText, toCsv } from '../features/feature-pack/utils'
import { PageHeader, Stat, StateBox, StatusChip } from '../ui/kit'

interface StatementInvoice {
  id: string
  invoice_no: string
  created_at: string
  total_amount: number
  total_paid: number
  total_outstanding: number
  payment_status: string
  status: string
}

interface StatementPayment {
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

interface StatementDispute {
  id: string
  invoice_no?: string | null
  manual_bill_number?: string | null
  reason: string
  amount?: number | null
  status: string
  resolution_note?: string | null
  created_at: string
}

interface Statement {
  client_name: string
  date_from: string
  date_to: string
  opening_balance: number
  invoiced_total: number
  paid_total: number
  closing_balance: number
  invoices: StatementInvoice[]
  payments: StatementPayment[]
  disputes?: StatementDispute[]
  currency: string
}

const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

export function StatementPage() {
  const today = useMemo(() => new Date(), [])
  const [from, setFrom] = useState(() => iso(new Date(today.getFullYear(), today.getMonth(), 1)))
  const [to, setTo] = useState(() => iso(today))

  const params = useMemo(
    () => ({ date_from: from || undefined, date_to: to || undefined }),
    [from, to],
  )
  const { data, error, loading, updating, lastUpdated, reload } = useQuery<Statement>(
    '/client-portal/statement',
    params,
  )
  // Older deployments may not return every section yet: never crash the page.
  const invoices = data?.invoices ?? []
  const payments = data?.payments ?? []
  const disputes = data?.disputes ?? []

  /** One CSV with the balances, then each section, for accounting. */
  const exportCsv = () => {
    if (!data) return
    const invoices = data.invoices ?? []
    const payments = data.payments ?? []
    const disputes = data.disputes ?? []
    const content = [
      `Statement of account,${csvCell(data.client_name)},${data.date_from},${data.date_to}`,
      `Opening balance,${data.opening_balance}`,
      `Invoiced in period,${data.invoiced_total}`,
      `Paid in period,${data.paid_total}`,
      `Closing balance,${data.closing_balance}`,
      '',
      'Invoices issued',
      toCsv(invoices, [
        { key: 'invoice', label: 'Invoice', value: (row) => row.invoice_no },
        { key: 'issued', label: 'Issued', value: (row) => row.created_at },
        { key: 'total', label: 'Total', value: (row) => row.total_amount },
        { key: 'paid', label: 'Paid', value: (row) => row.total_paid },
        { key: 'outstanding', label: 'Outstanding', value: (row) => row.total_outstanding },
        { key: 'payment', label: 'Payment status', value: (row) => row.payment_status },
      ]),
      '',
      'Receipts recorded',
      toCsv(payments, [
        { key: 'received', label: 'Received', value: (row) => row.payment_date },
        { key: 'amount', label: 'Amount', value: (row) => row.amount },
        { key: 'method', label: 'Method', value: (row) => row.payment_method ?? '' },
        { key: 'reference', label: 'Reference', value: (row) => row.reference ?? '' },
        { key: 'bill', label: 'Bill', value: (row) => row.bill_number ?? row.bill_id },
        { key: 'invoice', label: 'Invoice', value: (row) => row.invoice_no ?? '' },
      ]),
      '',
      'Disputes raised',
      toCsv(disputes, [
        { key: 'raised', label: 'Raised', value: (row) => row.created_at },
        { key: 'against', label: 'Against', value: (row) => row.invoice_no ?? row.manual_bill_number ?? '' },
        { key: 'reason', label: 'Reason', value: (row) => row.reason },
        { key: 'amount', label: 'Amount', value: (row) => row.amount ?? '' },
        { key: 'status', label: 'Status', value: (row) => row.status },
        { key: 'resolution', label: 'Resolution', value: (row) => row.resolution_note ?? '' },
      ]),
    ].join('\n')
    downloadText(`statement-${data.date_from}-${data.date_to}.csv`, content, 'text/csv;charset=utf-8')
  }

  const setThisMonth = () => {
    setFrom(iso(new Date(today.getFullYear(), today.getMonth(), 1)))
    setTo(iso(today))
  }
  const setLastMonth = () => {
    setFrom(iso(new Date(today.getFullYear(), today.getMonth() - 1, 1)))
    setTo(iso(new Date(today.getFullYear(), today.getMonth(), 0)))
  }

  return (
    <>
      <PageHeader
        title="Statement"
        subtitle="Invoices issued and receipts recorded for a period"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh statement" />
            <button type="button" className="btn btn-secondary" onClick={exportCsv} disabled={!data}>
              <Download aria-hidden="true" /> CSV
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => window.print()} disabled={!data}>
              <Printer aria-hidden="true" /> Print / Save PDF
            </button>
          </>
        }
      />

      <div className="server-filters no-print">
        <label className="server-filters__field">
          <span>From</span>
          <input type="date" className="field-input" value={from} onChange={(event) => setFrom(event.target.value)} />
        </label>
        <label className="server-filters__field">
          <span>To</span>
          <input type="date" className="field-input" value={to} onChange={(event) => setTo(event.target.value)} />
        </label>
        <div className="flex items-center gap-1.5">
          <button type="button" className="btn btn-ghost" onClick={setThisMonth}>This month</button>
          <button type="button" className="btn btn-ghost" onClick={setLastMonth}>Last month</button>
        </div>
      </div>

      <StateBox loading={loading} error={error} onRetry={reload}>
        {data ? (
          <article className="statement-doc">
            <header className="statement-doc__head">
              <div>
                <p className="statement-doc__eyebrow">Statement of account</p>
                <h2>{data.client_name}</h2>
              </div>
              <div className="statement-doc__period">
                <span>{formatDate(data.date_from)} – {formatDate(data.date_to)}</span>
                <small>Generated {formatDate(new Date().toISOString())}</small>
              </div>
            </header>

            <div className="overview-stats">
              <Stat label="Opening balance" value={formatMoney(data.opening_balance, data.currency)} hint="Implied from the live balance" />
              <Stat label="Invoiced in period" value={formatMoney(data.invoiced_total, data.currency)} hint={`${invoices.length} invoice${data.invoices.length === 1 ? '' : 's'}`} />
              <Stat label="Paid in period" value={formatMoney(data.paid_total, data.currency)} hint={`${payments.length} receipt${payments.length === 1 ? '' : 's'}`} />
              <Stat label="Closing balance" value={formatMoney(data.closing_balance, data.currency)} hint="Outstanding right now" />
            </div>

            <section className="statement-doc__section" aria-labelledby="statement-invoices">
              <h3 id="statement-invoices">Invoices issued</h3>
              {invoices.length === 0 ? (
                <p className="fp-detail-note">No invoices were issued in this period.</p>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Invoice</th>
                        <th>Issued</th>
                        <th className="text-right">Total</th>
                        <th className="text-right">Paid</th>
                        <th className="text-right">Outstanding</th>
                        <th>Payment</th>
                      </tr>
                    </thead>
                    <tbody>
                      {invoices.map((invoice) => (
                        <tr key={invoice.id}>
                          <td className="font-semibold">{invoice.invoice_no}</td>
                          <td>{formatDate(invoice.created_at)}</td>
                          <td className="text-right tabular-nums">{formatMoney(invoice.total_amount, data.currency)}</td>
                          <td className="text-right tabular-nums">{formatMoney(invoice.total_paid, data.currency)}</td>
                          <td className="text-right tabular-nums">{formatMoney(invoice.total_outstanding, data.currency)}</td>
                          <td><StatusChip status={invoice.payment_status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="statement-doc__section" aria-labelledby="statement-payments">
              <h3 id="statement-payments">Receipts recorded</h3>
              {payments.length === 0 ? (
                <p className="fp-detail-note">No payments were recorded in this period.</p>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Received</th>
                        <th>Amount</th>
                        <th>Method</th>
                        <th>Reference</th>
                        <th>Bill</th>
                        <th>Invoice</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((payment) => (
                        <tr key={payment.id}>
                          <td>{formatDate(payment.payment_date)}</td>
                          <td className="font-semibold tabular-nums">{formatMoney(payment.amount, data.currency)}</td>
                          <td>{payment.payment_method ?? '—'}</td>
                          <td>{payment.reference ?? '—'}</td>
                          <td>{payment.bill_number ?? payment.bill_id.slice(-8)}</td>
                          <td>{payment.invoice_no ?? 'Not invoiced'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="statement-doc__section" aria-labelledby="statement-disputes">
              <h3 id="statement-disputes">Disputes raised</h3>
              {disputes.length === 0 ? (
                <p className="fp-detail-note">No disputes were raised in this period.</p>
              ) : (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Raised</th>
                        <th>Against</th>
                        <th>Reason</th>
                        <th className="text-right">Amount</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {disputes.map((dispute) => (
                        <tr key={dispute.id}>
                          <td>{formatDate(dispute.created_at)}</td>
                          <td>
                            {dispute.invoice_no
                              ? `Invoice ${dispute.invoice_no}`
                              : dispute.manual_bill_number
                                ? `Bill ${dispute.manual_bill_number}`
                                : '—'}
                          </td>
                          <td>
                            {dispute.reason}
                            {dispute.resolution_note ? ` · ${dispute.resolution_note}` : ''}
                          </td>
                          <td className="text-right tabular-nums">
                            {dispute.amount != null ? formatMoney(dispute.amount, data.currency) : '—'}
                          </td>
                          <td><StatusChip status={dispute.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <p className="statement-doc__note">
              Opening + invoiced − paid = closing. The closing balance is the outstanding balance of your
              account at the time this statement was generated, so late payments may not yet appear here.
            </p>
          </article>
        ) : null}
      </StateBox>
    </>
  )
}
