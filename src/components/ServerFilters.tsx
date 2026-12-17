import { useCallback, useEffect, useMemo, useState } from 'react'
import { Search, SlidersHorizontal } from 'lucide-react'
import clsx from 'clsx'

/**
 * Server-side list filtering for the client portal.
 *
 * The portal endpoints accept `q`, a status field, `date_from`/`date_to` and a
 * whitelisted `sort`/`order`. FeatureTable's own search box only sees the rows
 * already loaded on the current page, so these controls drive the request
 * itself — a filter matches records on every page, not just the visible one.
 */

import {
  EMPTY_FILTERS,
  emptyListCopy,
  serverListParams,
  type ListParamsOptions,
  type ServerFilters,
} from './serverParams'

export { EMPTY_FILTERS, emptyListCopy, serverListParams }
export type { ListParamsOptions, ServerFilters }

const SEARCH_DEBOUNCE_MS = 300

/**
 * Holds filter state and returns a debounced copy safe to use as request
 * params — the query key must not change on every keystroke.
 */
export function useServerFilters(initial: Partial<ServerFilters> = {}) {
  const [filters, setFilters] = useState<ServerFilters>({ ...EMPTY_FILTERS, ...initial })
  const [debouncedQ, setDebouncedQ] = useState(filters.q)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(filters.q), SEARCH_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [filters.q])

  const set = useCallback((patch: Partial<ServerFilters>) => {
    setFilters((current) => ({ ...current, ...patch }))
  }, [])

  const reset = useCallback(() => setFilters({ ...EMPTY_FILTERS }), [])

  const settled = useMemo<ServerFilters>(
    () => ({ ...filters, q: debouncedQ }),
    [filters, debouncedQ],
  )

  const isActive =
    Boolean(settled.q || settled.status || settled.dateFrom || settled.dateTo || settled.sort)

  return { filters, settled, set, reset, isActive }
}

export interface SortOption {
  value: string
  label: string
}

export function ServerFiltersBar({
  filters,
  onChange,
  statusOptions = [],
  sortOptions = [],
  statusParamLabel = 'Status',
  showDates = true,
  showSort = true,
}: {
  filters: ServerFilters
  onChange: (patch: Partial<ServerFilters>) => void
  statusOptions?: { value: string; label: string }[]
  sortOptions?: SortOption[]
  statusParamLabel?: string
  showDates?: boolean
  showSort?: boolean
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const activeCount =
    (filters.status ? 1 : 0) +
    (filters.dateFrom ? 1 : 0) +
    (filters.dateTo ? 1 : 0) +
    (filters.sort ? 1 : 0)
  const hasAdvanced =
    statusOptions.length > 0 || showDates || (showSort && sortOptions.length > 0)
  return (
    <div className="server-filters" role="search" aria-label="Server-side filters">
      <label className="server-filters__search">
        <Search aria-hidden="true" />
        <span className="sr-only">Search records</span>
        <input
          type="search"
          className="field-input"
          placeholder="Search…"
          value={filters.q}
          onChange={(event) => onChange({ q: event.target.value })}
        />
      </label>

      {hasAdvanced ? (
        <button
          type="button"
          className="btn btn-secondary server-filters__toggle"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((current) => !current)}
        >
          <SlidersHorizontal aria-hidden="true" />
          Filters
          {activeCount > 0 ? <span className="server-filters__count">{activeCount}</span> : null}
        </button>
      ) : null}

      <div className={clsx('server-filters__advanced', advancedOpen && 'is-open')}>
        {statusOptions.length > 0 ? (
          <label className="server-filters__field">
            <span>{statusParamLabel}</span>
            <select
              className="field-input"
              value={filters.status}
              onChange={(event) => onChange({ status: event.target.value })}
            >
              <option value="">All statuses</option>
              {statusOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {showDates ? (
          <>
            <label className="server-filters__field">
              <span>From</span>
              <input
                type="date"
                className="field-input"
                value={filters.dateFrom}
                onChange={(event) => onChange({ dateFrom: event.target.value })}
              />
            </label>
            <label className="server-filters__field">
              <span>To</span>
              <input
                type="date"
                className="field-input"
                value={filters.dateTo}
                onChange={(event) => onChange({ dateTo: event.target.value })}
              />
            </label>
          </>
        ) : null}

        {showSort && sortOptions.length > 0 ? (
          <label className="server-filters__field">
            <span>Sort by</span>
            <select
              className="field-input"
              value={filters.sort}
              onChange={(event) => onChange({ sort: event.target.value })}
            >
              <option value="">Default order</option>
              {sortOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        {filters.order !== 'desc' || filters.sort ? (
          <button
            type="button"
            className="btn btn-ghost server-filters__order"
            onClick={() => onChange({ order: filters.order === 'asc' ? 'desc' : 'asc' })}
          >
            {filters.order === 'asc' ? 'Ascending' : 'Descending'}
          </button>
        ) : null}
      </div>
    </div>
  )
}
