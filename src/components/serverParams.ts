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
