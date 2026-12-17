import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Printer } from 'lucide-react'
import { formatDate, formatMoney, useQuery } from '../api/hooks'
import type { InvoiceDetail, InvoiceDispute } from '../api/invoice-types'
import { formatNumber } from '../features/feature-pack/utils'
import { PageHeader, StateBox, StatusChip } from '../ui/kit'

const CURRENCY = 'LKR'

/**
 * The invoice as a document: one page the hotel can print or save as PDF.
 * Amounts come from the invoice resource; this page never adds money itself.
 */
export function InvoicePrintPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { data, error, loading, reload } = useQuery<InvoiceDetail>(`/client-portal/invoices/${id}`)
  const disputes = useQuery<{ items?: InvoiceDispute[] }>('/client-portal/disputes', { invoice_id: id })
  const invoiceDisputes = disputes.data?.items ?? []

  return (
    <>
      <PageHeader
        title="Invoice document"
        subtitle={data?.invoice_no ?? 'Consolidated statement'}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/invoices')}>
              <ArrowLeft aria-hidden="true" /> Back to invoices
            </button>
            <button type="button" className="btn btn-primary" onClick={() => window.print()}>
              <Printer aria-hidden="true" /> Print / Save PDF
            </button>
          </div>
        }
      />

      <StateBox loading={loading} error={error} onRetry={reload}>
        {data ? (
          <article className="invoice-doc">
            <header className="invoice-doc__head">
              <div>
                <p className="invoice-doc__brand">LoveLaundry</p>
                <p className="invoice-doc__sub">Hotel desk · consolidated statement</p>
              </div>
              <div className="invoice-doc__title">
                <h1>INVOICE</h1>
                <p>{data.invoice_no}</p>
                <StatusChip status={data.status} />
              </div>
            </header>

            <section className="invoice-doc__meta">
              <div>
                <span>Issued to</span>
                <strong>{data.client_name ?? 'Hotel account'}</strong>
              </div>
              <div>
                <span>Issued</span>
                <strong>{formatDate(data.created_at)}</strong>
              </div>
              <div>
                <span>Period</span>
                <strong>
                  {formatDate(data.date_from)} – {formatDate(data.date_to)}
                </strong>
              </div>
              <div>
                <span>Payment</span>
                <strong>{data.payment_status ?? data.status}</strong>
              </div>
            </section>

            <div className="invoice-doc__table-wrap">
              <table className="invoice-doc__table">
              <thead>
                <tr>
                  <th>Bill / item</th>
                  <th className="num">Qty</th>
                  <th className="num">Unit price</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {data.bills.map((bill) => (
                  <BillRows key={bill.id} bill={bill} />
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Invoice total</td>
                  <td className="num">{formatMoney(data.total_amount, CURRENCY)}</td>
                </tr>
                <tr>
                  <td colSpan={3}>Paid</td>
                  <td className="num">{formatMoney(data.total_paid, CURRENCY)}</td>
                </tr>
                <tr className="invoice-doc__balance">
                  <td colSpan={3}>Balance due</td>
                  <td className="num">{formatMoney(data.total_outstanding, CURRENCY)}</td>
                </tr>
              </tfoot>
            </table>
            </div>

            {(data.payments ?? []).length > 0 ? (
              <section className="invoice-doc__payments">
                <h2>Payments received</h2>
                <div className="invoice-doc__table-wrap">
              <table className="invoice-doc__table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Method / reference</th>
                      <th className="num">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.payments ?? []).map((payment) => (
                      <tr key={payment.id}>
                        <td>{formatDate(payment.payment_date)}</td>
                        <td>
                          {[payment.payment_method, payment.reference].filter(Boolean).join(' · ') || '—'}
                          {payment.reversed_at ? ' · reversed' : ''}
                        </td>
                        <td className="num">{formatMoney(payment.amount, CURRENCY)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </section>
            ) : null}

            {invoiceDisputes.length > 0 ? (
              <section className="invoice-doc__payments">
                <h2>Disputes on this invoice</h2>
                <table className="invoice-doc__table">
                  <thead>
                    <tr>
                      <th>Raised</th>
                      <th>Reason</th>
                      <th className="num">Amount</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceDisputes.map((dispute) => (
                      <tr key={dispute.id}>
                        <td>{formatDate(dispute.created_at)}</td>
                        <td>
                          {dispute.reason}
                          {dispute.resolution_note ? ` · ${dispute.resolution_note}` : ''}
                        </td>
                        <td className="num">
                          {dispute.amount != null ? formatMoney(dispute.amount, CURRENCY) : '—'}
                        </td>
                        <td>{dispute.status.replaceAll('_', ' ').toLowerCase()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ) : null}

            {data.notes ? <p className="invoice-doc__notes">{data.notes}</p> : null}

            <footer className="invoice-doc__foot">
              <span>Generated from your LoveLaundry hotel account.</span>
              <span>Questions? Contact your laundry provider.</span>
            </footer>
          </article>
        ) : null}
      </StateBox>
    </>
  )
}

function BillRows({ bill }: { bill: InvoiceDetail['bills'][number] }) {
  const items = bill.items ?? []
  return (
    <>
      <tr className="invoice-doc__bill">
        <td>
          <strong>{bill.manual_bill_number || `BILL-${bill.id.slice(-6).toUpperCase()}`}</strong>
          <span className="invoice-doc__muted"> · {formatDate(bill.created_at)}</span>
        </td>
        <td className="num">{formatNumber(bill.total_quantity ?? 0)}</td>
        <td className="num">—</td>
        <td className="num">{formatMoney(bill.grand_total, CURRENCY)}</td>
      </tr>
      {items.map((item, index) => (
        <tr key={`${bill.id}-${index}`} className="invoice-doc__item">
          <td>
            {item.item_name}
            {item.piece_count ? <span className="invoice-doc__muted"> · {formatNumber(item.piece_count)} pcs</span> : null}
          </td>
          <td className="num">{formatNumber(item.quantity)} {item.unit ?? ''}</td>
          <td className="num">{formatMoney(item.unit_price, CURRENCY)}</td>
          <td className="num">{formatMoney(item.line_total ?? item.quantity * item.unit_price, CURRENCY)}</td>
        </tr>
      ))}
    </>
  )
}
