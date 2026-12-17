import { useMemo } from 'react'
import { useQuery } from '../api/hooks'
import { formatDateTime } from '../features/feature-pack/utils'
import { StatusChip } from '../ui/kit'

interface LinenHandoff {
  id: string
  linen_id: string | null
  action: string | null
  from_status: string | null
  to_status: string | null
  timestamp: string | null
  user: string | null
  actor_side: string | null
  gate_pass_id: string | null
  gate_pass_number: string | null
  delivery_id: string | null
}

interface HandoffResponse {
  total: number
  items: LinenHandoff[]
}

const HANDOFF_LIMIT = 100

function HandoffList({ gatePassId, deliveryId }: { gatePassId?: string; deliveryId?: string }) {
  const params = useMemo(
    () =>
      gatePassId
        ? { gate_pass_id: gatePassId, limit: HANDOFF_LIMIT }
        : { delivery_id: deliveryId, limit: HANDOFF_LIMIT },
    [gatePassId, deliveryId],
  )
  const { data, error, loading } = useQuery<HandoffResponse>('/client-portal/linen-handoffs', params)
  const items = data?.items ?? []
  const total = data?.total ?? 0
  const label = gatePassId ? 'gate pass' : 'delivery'

  return (
    <section className="linen-handoffs" aria-label="Scanned linens">
      <h3>Scanned linens</h3>
      {loading && !data ? (
        <p className="linen-handoffs__empty">Loading scanned linens…</p>
      ) : error && !data ? (
        <p className="linen-handoffs__empty">Scanned linens could not be loaded: {error}</p>
      ) : items.length === 0 ? (
        <p className="linen-handoffs__empty">No linens have been scanned against this {label} yet.</p>
      ) : (
        <>
          <ul className="linen-handoffs__list">
            {items.map((item) => (
              <li key={item.id}>
                <div className="linen-handoffs__head">
                  <strong>{item.linen_id || 'Unknown tag'}</strong>
                  <time>{formatDateTime(item.timestamp)}</time>
                </div>
                <p className="linen-handoffs__flow">
                  <StatusChip status={item.from_status || 'Unknown'} />
                  <span aria-hidden="true">→</span>
                  <StatusChip status={item.to_status} />
                </p>
                {item.user ? <small className="linen-handoffs__actor">{item.user}</small> : null}
              </li>
            ))}
          </ul>
          {total > items.length ? (
            <p className="linen-handoffs__empty">
              Showing the newest {items.length} of {total} scans.
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}

/** Tags scanned against one gate pass or delivery, newest first. */
export function LinenHandoffs({ gatePassId, deliveryId }: { gatePassId?: string; deliveryId?: string }) {
  if (!gatePassId && !deliveryId) return null
  return <HandoffList gatePassId={gatePassId} deliveryId={deliveryId} />
}
