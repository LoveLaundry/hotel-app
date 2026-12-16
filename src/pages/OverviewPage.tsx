import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight,
  Bell,
  FileText,
  PackageCheck,
  ReceiptText,
  ScanLine,
  Shirt,
  Ticket,
  Truck,
  Wallet,
} from 'lucide-react'
import { Notice, PageHeader, Stat, StateBox } from '../ui/kit'
import { formatDateTime, formatNumber } from '../features/feature-pack/utils'
import { DataFreshness, RefreshButton } from '../features/feature-pack/components'
import { formatMoney, useQuery } from '../api/hooks'

interface Summary {
  hotel: string
  laundry_id: string
  open_gate_passes: number
  deliveries_this_month: number
  outstanding_amount: number
  invoiced_this_month: number
  payments_this_month?: number
  overdue_invoices?: number
  currency: string
  totals_truncated: boolean
}

interface PortalNotice {
  type: string
  ref_id: string
  title: string
  detail?: string | null
  created_at?: string
}

interface NoticesResponse {
  items?: PortalNotice[]
}

const QUICK_LINKS = [
  { to: '/gate-passes', label: 'Gate passes', hint: 'Collections from your property', Icon: Ticket },
  { to: '/linens', label: 'Linen tags', hint: 'Tag identity and movement history', Icon: Shirt },
  { to: '/deliveries', label: 'Incoming deliveries', hint: 'Laundry deliveries received at your property', Icon: Truck },
  { to: '/bills', label: 'Bills', hint: 'Charges and their invoice tags', Icon: ReceiptText },
  { to: '/invoices', label: 'Invoices', hint: 'Statements that group your bills', Icon: FileText },
  { to: '/payments', label: 'Payments', hint: 'Receipts recorded against your bills', Icon: Wallet },
] as const

const NOTICE_META: Record<string, { Icon: typeof Bell; to: string }> = {
  invoice_outstanding: { Icon: ReceiptText, to: '/invoices' },
  ready_for_delivery: { Icon: PackageCheck, to: '/gate-passes' },
  out_for_delivery: { Icon: Truck, to: '/deliveries' },
}

/** Animate a number once, respecting reduced motion and throttled tabs. */
function useCountUp(target: number, duration = 650): number {
  const [value, setValue] = useState(0)
  const previous = useRef(0)
  useEffect(() => {
    const from = previous.current
    if (from === target) {
      setValue(target)
      return
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      previous.current = target
      setValue(target)
      return
    }
    const started = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const progress = Math.min(1, (now - started) / duration)
      const eased = 1 - Math.pow(1 - progress, 3)
      setValue(from + (target - from) * eased)
      if (progress < 1) frame = requestAnimationFrame(tick)
      else previous.current = target
    }
    frame = requestAnimationFrame(tick)
    // rAF is throttled in background tabs; never leave a wrong number behind.
    const settle = window.setTimeout(() => {
      previous.current = target
      setValue(target)
    }, duration + 150)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(settle)
    }
  }, [target, duration])
  return value
}

function AnimatedStat({
  label,
  target,
  hint,
  format,
}: {
  label: string
  target: number
  hint?: string
  format: (value: number) => string
}) {
  const value = useCountUp(target)
  return <Stat label={label} value={format(value)} hint={hint} />
}

export function OverviewPage() {
  const { data, error, loading, updating, lastUpdated, reload } = useQuery<Summary>('/client-portal/summary')
  // The same cached feed the notification bell uses - no extra request.
  const notices = useQuery<NoticesResponse>('/client-portal/notifications', { limit: 5 })

  const currency = data?.currency
  const outstanding = data?.outstanding_amount ?? 0
  const openPasses = data?.open_gate_passes ?? 0
  const received = data?.deliveries_this_month ?? 0
  const monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric' }).format(new Date())

  const healthTitle =
    outstanding > 0
      ? 'A balance is waiting on you.'
      : openPasses > 0
        ? 'Linen is still with the laundry.'
        : 'You are all clear this month.'
  const paidThisMonth = data?.payments_this_month ?? 0
  const healthCopy = [
    `${received} deliver${received === 1 ? 'y' : 'ies'} received`,
    `${openPasses} gate pass${openPasses === 1 ? '' : 'es'} open`,
    outstanding > 0 ? `${formatMoney(outstanding, currency)} outstanding` : null,
    paidThisMonth > 0 ? `${formatMoney(paidThisMonth, currency)} paid this month` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const attention: Array<{ to: string; label: string; detail: string; tone: string }> = []
  const overdueInvoices = data?.overdue_invoices ?? 0
  if (overdueInvoices > 0) {
    attention.push({
      to: '/invoices',
      label: `${overdueInvoices} overdue invoice${overdueInvoices === 1 ? '' : 's'}`,
      detail: 'Past the 7-day payment term',
      tone: 'danger',
    })
  }
  if (outstanding > 0) {
    attention.push({
      to: '/invoices',
      label: `${formatMoney(outstanding, currency)} outstanding`,
      detail: 'Unpaid invoices',
      tone: 'warning',
    })
  }
  if (openPasses > 0) {
    attention.push({
      to: '/gate-passes',
      label: `${openPasses} open gate pass${openPasses === 1 ? '' : 'es'}`,
      detail: 'Still at the laundry',
      tone: 'info',
    })
  }
  if (data && received === 0) {
    attention.push({
      to: '/deliveries',
      label: 'No deliveries received this month',
      detail: 'Check incoming deliveries',
      tone: 'neutral',
    })
  }

  const latest = (notices.data?.items ?? []).slice(0, 4)

  return (
    <>
      <PageHeader
        title={data?.hotel ?? 'Overview'}
        subtitle="This month with your laundry provider"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh overview" />
          </>
        }
      />

      <StateBox
        loading={loading}
        error={error}
        empty={!error && !loading && !data}
        onRetry={reload}
        emptyTitle="No summary is available yet"
        emptyDetail="Your provider has not published a monthly summary for this account. Refresh to try again."
        emptyAction={
          <>
            <RefreshButton onRefresh={reload} label="Refresh overview" />
            <Link to="/scan" className="btn btn-primary">
              <ScanLine aria-hidden="true" /> Scan linen
            </Link>
          </>
        }
      >
        <section className="overview-hero" aria-label="Month at a glance">
          <div className="overview-hero__copy">
            <p className="overview-hero__eyebrow">{monthLabel} · monthly summary</p>
            <h2 className="overview-hero__title">{healthTitle}</h2>
            <p className="overview-hero__meta">{healthCopy}</p>
          </div>
          <div className="overview-hero__actions">
            <Link to="/scan" className="btn btn-primary">
              <ScanLine aria-hidden="true" /> Scan linen
            </Link>
            <Link to="/invoices" className="btn btn-secondary">
              Review invoices
            </Link>
          </div>
        </section>

        <div className="overview-stats">
          <Link to="/gate-passes" className="overview-stat-link">
            <AnimatedStat
              label="Open gate passes"
              target={openPasses}
              hint="Still at the laundry"
              format={(value) => formatNumber(Math.round(value))}
            />
          </Link>
          <Link to="/deliveries" className="overview-stat-link">
            <AnimatedStat
              label="Received this month"
              target={received}
              hint="Deliveries from your laundry"
              format={(value) => formatNumber(Math.round(value))}
            />
          </Link>
          <Link to="/bills" className="overview-stat-link">
            <AnimatedStat
              label="Outstanding"
              target={outstanding}
              hint="Unpaid bills"
              format={(value) => formatMoney(value, currency)}
            />
          </Link>
          <Link to="/invoices" className="overview-stat-link">
            <AnimatedStat
              label="Invoiced this month"
              target={data?.invoiced_this_month ?? 0}
              hint={data?.totals_truncated ? 'Partial total — older history not counted' : 'Invoice documents issued'}
              format={(value) => formatMoney(value, currency)}
            />
          </Link>
        </div>

        {attention.length > 0 ? (
          <section className="overview-attention" aria-label="Needs attention">
            <h2>Needs attention</h2>
            <ul>
              {attention.map((item) => (
                <li key={item.label}>
                  <Link to={item.to}>
                    <span className={`overview-attention__dot is-${item.tone}`} aria-hidden="true" />
                    <span className="overview-attention__text">
                      <strong>{item.label}</strong>
                      <small>{item.detail}</small>
                    </span>
                    <ArrowUpRight aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {data?.totals_truncated ? (
          <Notice tone="warning" title="Partial monthly total">
            Older history is not counted in this figure. The full amount appears on your statement.
          </Notice>
        ) : null}
      </StateBox>

      <div className="overview-columns">
        <section className="overview-quick" aria-label="Operational areas">
          <div className="overview-quick__head">
            <h2>Operational areas</h2>
            <p>Open a record list without leaving your current scope.</p>
          </div>
          <div className="overview-quick__grid">
            {QUICK_LINKS.map(({ to, label, hint, Icon }) => (
              <Link key={to} to={to} className="overview-quick__link">
                <Icon size={18} aria-hidden="true" />
                <span>
                  <strong>{label}</strong>
                  <small>{hint}</small>
                </span>
                <ArrowUpRight size={15} aria-hidden="true" />
              </Link>
            ))}
          </div>
        </section>

        <section className="overview-updates" aria-label="Latest updates">
          <div className="overview-quick__head">
            <h2>Latest updates</h2>
            <p>Newest notices from your laundry.</p>
          </div>
          {latest.length === 0 ? (
            <p className="overview-updates__empty">Nothing new right now. Actionable notices appear here.</p>
          ) : (
            <ul className="overview-updates__list">
              {latest.map((notice, index) => {
                const meta = NOTICE_META[notice.type] ?? { Icon: Bell, to: '/notifications' }
                const Icon = meta.Icon
                return (
                  <li key={`${notice.type}-${notice.ref_id}-${index}`}>
                    <Link to={meta.to} className="overview-updates__item">
                      <span className="overview-updates__icon" aria-hidden="true">
                        <Icon />
                      </span>
                      <span className="overview-updates__body">
                        <strong>{notice.title}</strong>
                        {notice.detail ? <small>{notice.detail}</small> : null}
                        {notice.created_at ? <time>{formatDateTime(notice.created_at)}</time> : null}
                      </span>
                      <ArrowUpRight aria-hidden="true" />
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
          <Link to="/notifications" className="text-link overview-updates__all">
            All notifications <ArrowUpRight aria-hidden="true" />
          </Link>
        </section>
      </div>
    </>
  )
}
