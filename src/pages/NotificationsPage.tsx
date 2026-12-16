import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, Check, FileText, PackageCheck, Truck } from 'lucide-react'
import { formatDateTime } from '../features/feature-pack/utils'
import { useQuery } from '../api/hooks'
import { DataFreshness, RefreshButton } from '../features/feature-pack/components'
import { useFeatures } from '../features/feature-pack/context'
import { PageHeader, StateBox } from '../ui/kit'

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
  out_for_delivery: { icon: Truck, href: '/deliveries', label: 'Incoming delivery' },
}

interface Row {
  id: string
  type: string
  label: string
  title: string
  detail: string
  at: string
  href?: string
  read: boolean
  local: boolean
}

/** Calendar bucket for a timestamp, so the inbox reads as a timeline. */
function dayLabel(value: string): string {
  if (!value) return 'Earlier'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Earlier'
  const startOf = (input: Date) => new Date(input.getFullYear(), input.getMonth(), input.getDate()).getTime()
  const diff = Math.round((startOf(new Date()) - startOf(date)) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function NotificationsPage() {
  const { data, error, loading, updating, lastUpdated, reload } = useQuery<Response>(
    '/client-portal/notifications',
    { limit: 100 },
  )
  const { notifications: localNotices, markRead, markAllRead } = useFeatures()
  const [typeFilter, setTypeFilter] = useState('all')

  const rows = useMemo<Row[]>(() => {
    const remote = (data?.items ?? []).map((notice, index) => {
      const meta = TYPE_META[notice.type]
      return {
        id: `srv-${notice.type}-${notice.ref_id}-${index}`,
        type: notice.type,
        label: meta?.label ?? 'Update',
        title: notice.title,
        detail: notice.detail ?? '',
        at: notice.created_at,
        href: meta?.href,
        read: true,
        local: false,
      }
    })
    const mine = localNotices.map((notice) => ({
      id: notice.id,
      type: 'local',
      label: 'Portal',
      title: notice.title,
      detail: notice.body,
      at: notice.at,
      read: notice.read,
      local: true,
    }))
    return [...remote, ...mine].sort((a, b) => (b.at || '').localeCompare(a.at || ''))
  }, [data, localNotices])

  const types = useMemo(() => {
    const seen = new Map<string, { label: string; count: number }>()
    for (const row of rows) {
      const entry = seen.get(row.type) ?? { label: row.label, count: 0 }
      entry.count += 1
      seen.set(row.type, entry)
    }
    return [...seen.entries()]
  }, [rows])

  const unreadLocal = localNotices.filter((notice) => !notice.read).length
  const filtered = typeFilter === 'all' ? rows : rows.filter((row) => row.type === typeFilter)
  const groups = useMemo(() => {
    const map = new Map<string, Row[]>()
    for (const row of filtered) {
      const label = dayLabel(row.at)
      map.set(label, [...(map.get(label) ?? []), row])
    }
    return [...map.entries()]
  }, [filtered])

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Outstanding invoices, ready collections and incoming deliveries"
        actions={
          <>
            <DataFreshness at={lastUpdated} loading={updating} />
            <RefreshButton onRefresh={reload} label="Refresh notifications" />
          </>
        }
      />

      <div className="notification-toolbar">
        <div className="fp-chip-row" role="group" aria-label="Filter notifications">
          <button
            type="button"
            className={`fp-chip-toggle${typeFilter === 'all' ? ' is-active' : ''}`}
            aria-pressed={typeFilter === 'all'}
            onClick={() => setTypeFilter('all')}
          >
            All {rows.length}
          </button>
          {types.map(([type, meta]) => (
            <button
              key={type}
              type="button"
              className={`fp-chip-toggle${typeFilter === type ? ' is-active' : ''}`}
              aria-pressed={typeFilter === type}
              onClick={() => setTypeFilter(type)}
            >
              {meta.label} {meta.count}
            </button>
          ))}
        </div>
        {unreadLocal > 0 ? (
          <button type="button" className="btn btn-secondary" onClick={markAllRead}>
            <Check aria-hidden="true" /> Mark all read ({unreadLocal})
          </button>
        ) : null}
      </div>

      <StateBox
        loading={loading}
        error={error}
        onRetry={reload}
        empty={filtered.length === 0}
        emptyTitle="Nothing needs your attention right now."
        emptyDetail="Outstanding invoices, collections ready for delivery and incoming deliveries will appear here."
      >
        <div className="notification-groups">
          {groups.map(([label, items]) => (
            <section key={label} className="notification-group" aria-label={label}>
              <h2 className="fp-notification-group">{label}</h2>
              <ul className="notification-inbox">
                {items.map((row) => {
                  const Icon = TYPE_META[row.type]?.icon ?? Bell
                  const body = (
                    <article className={`notification-inbox__item${row.local && !row.read ? ' is-unread' : ''}`}>
                      <span className="notification-inbox__icon" aria-hidden="true">
                        <Icon />
                      </span>
                      <div className="notification-inbox__body">
                        <div className="notification-inbox__head">
                          <strong>{row.title}</strong>
                          <span className={`chip${row.local ? ' chip-positive' : ''}`}>{row.label}</span>
                          {!row.read ? <span className="chip chip-warning">Unread</span> : null}
                        </div>
                        {row.detail ? <p>{row.detail}</p> : null}
                        <small>{formatDateTime(row.at)}</small>
                      </div>
                      {row.local && !row.read ? (
                        <button
                          type="button"
                          className="btn btn-ghost fp-icon-button"
                          onClick={() => markRead(row.id)}
                          aria-label={`Mark ${row.title} as read`}
                        >
                          <Check aria-hidden="true" />
                        </button>
                      ) : null}
                    </article>
                  )
                  return (
                    <li key={row.id}>
                      {row.href ? <Link to={row.href}>{body}</Link> : body}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      </StateBox>
    </>
  )
}
