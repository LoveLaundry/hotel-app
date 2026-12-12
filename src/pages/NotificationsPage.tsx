import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Bell, FileText, PackageCheck, Truck } from 'lucide-react'
import { formatDateTime } from '../features/feature-pack/utils'
import { useQuery } from '../api/hooks'
import {
  DataFreshness,
  RefreshButton,
} from '../features/feature-pack/components'
import { PageHeader, StateBox, StatusChip } from '../ui/kit'

interface PortalNotice {
  type: string
  ref_id: string
  title: string
  detail?: string | null
  amount?: number | null
  created_at: string
}

interface Response {
  total: number
  items: PortalNotice[]
}

const TYPE_META: Record<string, { icon: typeof Bell; href?: string; label: string }> = {
  invoice_outstanding: { icon: FileText, href: '/invoices', label: 'Invoice' },
  ready_for_delivery: { icon: PackageCheck, href: '/gate-passes', label: 'Gate pass' },
  out_for_delivery: { icon: Truck, href: '/deliveries', label: 'Delivery' },
}

function noticeHref(notice: PortalNotice): string | undefined {
  return TYPE_META[notice.type]?.href
}

export function NotificationsPage() {
  const { data, error, loading, updating, lastUpdated, reload } = useQuery<Response>(
    '/client-portal/notifications',
    { limit: 100 },
  )
  const items = useMemo(() => data?.items ?? [], [data])

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Outstanding invoices, collections ready for delivery and deliveries on the way"
      />

      <div className="fp-table-toolbar fp-toolbar-separated">
        <DataFreshness at={lastUpdated} loading={updating} />
        <RefreshButton onRefresh={reload} label="Refresh notifications" />
      </div>

      <StateBox
        loading={loading}
        error={error}
        onRetry={reload}
        empty={items.length === 0}
        emptyTitle="Nothing needs your attention right now."
        emptyDetail="Outstanding invoices, collections ready for delivery and deliveries on the way will appear here."
      >
        <ul className="notification-inbox" aria-label="Notifications">
          {items.map((notice, index) => {
            const meta = TYPE_META[notice.type] ?? { icon: Bell, label: 'Update' }
            const Icon = meta.icon
            const body = (
              <article className="notification-inbox__item">
                <span className="notification-inbox__icon" aria-hidden="true">
                  <Icon />
                </span>
                <div className="notification-inbox__body">
                  <div className="notification-inbox__head">
                    <strong>{notice.title}</strong>
                    <StatusChip status={notice.type} />
                  </div>
                  {notice.detail ? <p>{notice.detail}</p> : null}
                  <small>{formatDateTime(notice.created_at)}</small>
                </div>
              </article>
            )
            const href = noticeHref(notice)
            return (
              <li key={`${notice.type}-${notice.ref_id}-${index}`}>
                {href ? <Link to={href}>{body}</Link> : body}
              </li>
            )
          })}
        </ul>
      </StateBox>
    </>
  )
}
