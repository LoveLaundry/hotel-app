import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Printer } from 'lucide-react'
import { formatDate, formatMoney, useQuery } from '../api/hooks'
import type { BillDetail, BillPayment } from '../api/bill-types'
import { formatNumber, normalizeItems } from '../features/feature-pack/utils'
import { PageHeader, StateBox, StatusChip } from '../ui/kit'

const CURRENCY = 'LKR'

function textOf(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function itemQuantity(item: Record<string, unknown>): number | null {
  return numberOf(item.qty ?? item.quantity ?? item.client_qty ?? item.received_qty ?? item.delivered_qty)
}

function itemUnitPrice(item: Record<string, unknown>): number | null {
  return numberOf(item.unit_price ?? item.price ?? item.rate)
}

function itemLineTotal(item: Record<string, unknown>): number | null {
  const explicit = numberOf(item.line_total ?? item.total ?? item.amount)
  if (explicit !== null) return explicit
  const quantity = itemQuantity(item)
  const price = itemUnitPrice(item)
  return quantity !== null && price !== null ? quantity * price : null
}

/**
 * The bill as a document: one page the hotel can print or save as PDF.
 * Amounts come from the bill resource; this page never adds money itself.
 */
export function BillPrintPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { data, error, loading, reload } = useQuery<BillDetail>(`/client-portal/bills/${id}`)
  const currency = data?.currency || CURRENCY
  const items = normalizeItems<Record<string, unknown>>(data?.items)
  const payments = normalizeItems<BillPayment>(data?.payments)
  const billNumber = data?.manual_bill_number || data?.quotation_title || (data ? `BILL-${data.id.slice(-6).toUpperCase()}` : 'Bill')

  return (
    <>
      <PageHeader
        title="Bill receipt"
        subtitle={billNumber}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-secondary" onClick={() => navigate('/bills')}>
              <ArrowLeft aria-hidden="true" /> Back to bills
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
                <p className="invoice-doc__sub">Hotel desk · bill receipt</p>
              </div>
              <div className="invoice-doc__title">
                <h1>BILL</h1>
                <p>{billNumber}</p>
                <StatusChip status={data.payment_status} />
              </div>
            </header>

            <section className="invoice-doc__meta">
              <div>
                <span>Bill date</span>
                <strong>{formatDate(data.created_at)}</strong>
              </div>
              <div>
                <span>Payment</span>
                <strong>{(data.payment_status ?? 'unknown').replaceAll('_', ' ').toLowerCase()}</strong>
              </div>
              <div>
                <span>Invoice reference</span>
                <strong>
                  {data.invoice_no
                    ? `${data.invoice_no}${
                        data.invoice_payment_status
                          ? ` · ${data.invoice_payment_status.replaceAll('_', ' ').toLowerCase()}`
                          : ''
                      }`
                    : 'Not invoiced'}
                </strong>
              </div>
              {data.invoiced_at ? (
                <div>
                  <span>Invoiced on</span>
                  <strong>{formatDate(data.invoiced_at)}</strong>
                </div>
              ) : null}
            </section>

            <div className="invoice-doc__table-wrap">
              <table className="invoice-doc__table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Qty</th>
                    <th className="num">Unit price</th>
                    <th className="num">Line total</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="invoice-doc__muted">
                        No line items on this bill.
                      </td>
                    </tr>
                  ) : (
                    items.map((item, index) => {
                      const name =
                        textOf(item.description) ??
                        textOf(item.item_name) ??
                        textOf(item.item_type) ??
                        `Line ${index + 1}`
                      const quantity = itemQuantity(item)
                      const unit = textOf(item.unit)
                      const price = itemUnitPrice(item)
                      const lineTotal = itemLineTotal(item)
                      const pieces = numberOf(item.piece_count)
                      return (
                        <tr key={textOf(item.id) ?? index} className="invoice-doc__item">
                          <td>
                            {name}
                            {pieces ? (
                              <span className="invoice-doc__muted"> · {formatNumber(pieces)} pcs</span>
                            ) : null}
                          </td>
                          <td className="num">
                            {quantity !== null ? `${formatNumber(quantity)}${unit ? ` ${unit}` : ''}` : '—'}
                          </td>
                          <td className="num">{price !== null ? formatMoney(price, currency) : '—'}</td>
                          <td className="num">{lineTotal !== null ? formatMoney(lineTotal, currency) : '—'}</td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}>Subtotal</td>
                    <td className="num">{formatMoney(data.total_amount ?? data.grand_total, currency)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3}>Discounts</td>
                    <td className="num">{formatMoney(-(data.discounts ?? 0), currency)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3}>Transport</td>
                    <td className="num">{formatMoney(data.transport_fee ?? 0, currency)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3}>Taxes</td>
                    <td className="num">{formatMoney(data.taxes ?? 0, currency)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3}>Additional charges</td>
                    <td className="num">{formatMoney(data.additional_charges ?? 0, currency)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3}>Grand total</td>
                    <td className="num">{formatMoney(data.grand_total, currency)}</td>
                  </tr>
                  <tr>
                    <td colSpan={3}>Paid</td>
                    <td className="num">{formatMoney(data.paid_amount, currency)}</td>
                  </tr>
                  <tr className="invoice-doc__balance">
                    <td colSpan={3}>Balance due</td>
                    <td className="num">{formatMoney(data.balance, currency)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <section className="invoice-doc__payments">
              <h2>Payment receipts</h2>
              {payments.length === 0 ? (
                <p className="invoice-doc__muted">No payments recorded against this bill yet.</p>
              ) : (
                <div className="invoice-doc__table-wrap">
                  <table className="invoice-doc__table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Method</th>
                        <th>Reference</th>
                        <th className="num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((payment) => (
                        <tr key={payment.id}>
                          <td>{formatDate(payment.payment_date)}</td>
                          <td>{payment.payment_method ?? '—'}</td>
                          <td>{payment.reference ?? '—'}</td>
                          <td className="num">{formatMoney(payment.amount, currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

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
