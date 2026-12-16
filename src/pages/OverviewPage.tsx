import { Link } from 'react-router-dom'
import { ArrowUpRight, FileText, ScanLine, Shirt, Ticket, Truck } from 'lucide-react'
import { Notice, PageHeader, Stat, StateBox } from '../ui/kit'
import { formatNumber } from '../features/feature-pack/utils'
import { DataFreshness, RefreshButton } from '../features/feature-pack/components'
import { formatMoney, useQuery } from '../api/hooks'

interface Summary {
  hotel: string
  laundry_id: string
  open_gate_passes: number
  deliveries_this_month: number
  outstanding_amount: number
  invoiced_this_month: number
  currency: string
  totals_truncated: boolean
}

const QUICK_LINKS = [
  { to: '/gate-passes', label: 'Gate passes', hint: 'Collections from your property', Icon: Ticket },
  { to: '/linens', label: 'Linen tags', hint: 'Tag identity and movement history', Icon: Shirt },
  { to: '/deliveries', label: 'Incoming deliveries', hint: 'Laundry deliveries received at your property', Icon: Truck },
  { to: '/invoices', label: 'Invoices', hint: 'Charges and settlement status', Icon: FileText },
] as const

export function OverviewPage() {
  const { data, error, loading, updating, lastUpdated, reload } = useQuery<Summary>('/client-portal/summary')

  return (
    <>
      <PageHeader
        title={data?.hotel ?? 'Overview'}
        subtitle="This month with your laundry provider"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh overview" />
            <Link to="/scan" className="btn btn-primary">
              <ScanLine aria-hidden="true" /> Scan linen
            </Link>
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
      >
        <div className="overview-stats">
          <Link to="/gate-passes" className="overview-stat-link">
            <Stat label="Open gate passes" value={formatNumber(data?.open_gate_passes)} hint="Still at the laundry" />
          </Link>
          <Link to="/deliveries" className="overview-stat-link">
            <Stat label="Received this month" value={formatNumber(data?.deliveries_this_month)} />
          </Link>
          <Link to="/invoices" className="overview-stat-link">
            <Stat
              label="Outstanding"
              value={formatMoney(data?.outstanding_amount, data?.currency)}
              hint="Unpaid invoices"
            />
          </Link>
          <Link to="/invoices" className="overview-stat-link">
            <Stat
              label="Invoiced this month"
              value={formatMoney(data?.invoiced_this_month, data?.currency)}
              hint={data?.totals_truncated ? 'Partial total — older history not counted' : undefined}
            />
          </Link>
        </div>

        {data?.totals_truncated ? (
          <Notice tone="warning" title="Partial monthly total">
            Older history is not counted in this figure. The full amount appears on your statement.
          </Notice>
        ) : null}
      </StateBox>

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
    </>
  )
}
