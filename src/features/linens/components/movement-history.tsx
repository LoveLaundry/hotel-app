import { useMemo, useState } from 'react'
import { formatDateTime } from '../../feature-pack/utils'
import { StatusChip } from '../../../ui/kit'
import { actionLabel, custodyOf, type LinenEvent } from '../model'

type HistoryFilter = 'all' | 'handover'

/** Movement history for one linen tag, with an all-events / handovers-only filter. */
export function MovementHistory({ events }: { events: LinenEvent[] }) {
  const [filter, setFilter] = useState<HistoryFilter>('all')
  const handovers = useMemo(
    () => events.filter((event) => custodyOf(event.from_status) !== custodyOf(event.to_status)),
    [events],
  )
  const shownEvents = filter === 'handover' ? handovers : events

  return (
    <>
      <div className="fp-chip-row" role="group" aria-label="Movement history filter">
        <button
          type="button"
          className={`fp-chip-toggle${filter === 'all' ? ' is-active' : ''}`}
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
        >
          All events {events.length}
        </button>
        <button
          type="button"
          className={`fp-chip-toggle${filter === 'handover' ? ' is-active' : ''}`}
          aria-pressed={filter === 'handover'}
          onClick={() => setFilter('handover')}
        >
          Handovers only {handovers.length}
        </button>
      </div>
      {shownEvents.length ? (
        <ol className="linen-history__list">
          {shownEvents.map((event) => (
            <li key={event.id}>
              <span className="linen-history__marker" aria-hidden="true" />
              <div className="linen-history__event">
                <div><strong>{actionLabel(event.action)}</strong><time>{formatDateTime(event.timestamp)}</time></div>
                <p className="linen-history__flow">
                  <StatusChip status={event.from_status || 'Unknown'} />
                  <span aria-hidden="true">→</span>
                  <StatusChip status={event.to_status} />
                  {custodyOf(event.from_status) !== custodyOf(event.to_status) ? (
                    <span className="chip chip-warning">Handover</span>
                  ) : null}
                </p>
                {event.user || event.actor_side ? (
                  <small className="linen-history__actor">
                    {event.actor_side ? (
                      <span className={`chip ${String(event.actor_side).toUpperCase() === 'HOTEL' ? 'chip-positive' : 'chip-warning'}`}>
                        {event.actor_side}
                      </span>
                    ) : null}
                    {event.user}
                  </small>
                ) : null}
                {event.gate_pass_id ? (
                  <small className="linen-history__reference">
                    Gate pass {event.gate_pass_number || event.gate_pass_id}
                  </small>
                ) : null}
                {event.delivery_id ? (
                  <small className="linen-history__reference" title={event.delivery_id}>
                    Delivery {event.delivery_id.slice(-8)}
                  </small>
                ) : null}
                {event.notes ? <small>{event.notes}</small> : null}
              </div>
            </li>
          ))}
        </ol>
      ) : filter === 'handover' ? (
        <p className="linen-history__empty">No custody handovers recorded for this tag.</p>
      ) : (
        <p className="linen-history__empty">No movement events have been recorded for this tag.</p>
      )}
    </>
  )
}
