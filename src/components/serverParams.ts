/**
 * Pure helpers for server-side list filtering — kept JSX-free so node:test
 * can exercise them without a DOM.
 */

export interface ServerFilters {
  /** Free-text query (`q` on most endpoints, `search` on linens). */
  q: string
  status: string
  dateFrom: string
  dateTo: string
  sort: string
  order: 'asc' | 'desc'
}

export const EMPTY_FILTERS: ServerFilters = {
  q: '',
  status: '',
  dateFrom: '',
  dateTo: '',
  sort: '',
  order: 'desc',
}

export interface ListParamsOptions {
  /** Query-param name for the free-text filter. Default `q`. */
  searchParam?: 'q' | 'search'
  /** Query-param name for the status filter. Default `status`. */
  statusParam?: string
  /** Endpoint accepts date_from/date_to. Default true. */
  dates?: boolean
  /** Endpoint accepts sort/order. Default true. */
  sort?: boolean
}

/**
 * Turn settled filter state into portal query params. Empty values are
 * omitted so the request stays clean and cache keys stay stable.
 */
export function serverListParams(
  filters: ServerFilters,
  pagination: { skip: number; limit: number },
  options: ListParamsOptions = {},
): Record<string, string | number> {
  const {
    searchParam = 'q',
    statusParam = 'status',
    dates = true,
    sort = true,
  } = options
  const params: Record<string, string | number> = {
    skip: pagination.skip,
    limit: pagination.limit,
  }
  if (filters.q) params[searchParam] = filters.q
  if (filters.status) params[statusParam] = filters.status
  if (dates) {
    if (filters.dateFrom) params.date_from = filters.dateFrom
    if (filters.dateTo) params.date_to = filters.dateTo
  }
  if (sort) {
    if (filters.sort) params.sort = filters.sort
    if (filters.sort || filters.order !== 'desc') params.order = filters.order
  }
  return params
}

export type InvoicedFilter = 'all' | 'invoiced' | 'uninvoiced'

/** `invoiced` query param for GET /client-portal/bills; `all` sends nothing. */
export function invoicedParam(value: InvoicedFilter): { invoiced?: 'true' | 'false' } {
  if (value === 'all') return {}
  return { invoiced: value === 'invoiced' ? 'true' : 'false' }
}

/**
 * Whether any server filter or page-local chip filter is narrowing a list.
 * Chips (invoice state, linen custody, …) live outside ServerFilters, so
 * each page passes whether its own chips are active.
 */
export function listFiltersActive(serverFiltersActive: boolean, ...pageFilters: boolean[]): boolean {
  return serverFiltersActive || pageFilters.some(Boolean)
}

/**
 * The invoice-state chips narrow the bills list too, but live outside
 * ServerFilters. They count when deciding whether an empty list means
 * "nothing recorded" or "nothing matched".
 */
export function billFiltersActive(serverFiltersActive: boolean, invoiced: InvoicedFilter): boolean {
  return listFiltersActive(serverFiltersActive, invoiced !== 'all')
}

/**
 * Copy for an empty list. When a filter is active the list is not empty
 * because there is no data, only because nothing matched: the unfiltered
 * "nothing recorded" copy would be a false statement and leaves the user
 * with no way back out.
 */
export function emptyListCopy(options: {
  filtersActive: boolean
  empty: { title: string; detail: string }
  filtered: { title: string; detail: string }
}): { title: string; detail: string } {
  return options.filtersActive ? options.filtered : options.empty
}
