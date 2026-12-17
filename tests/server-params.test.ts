import assert from 'node:assert/strict'
import test from 'node:test'

import {
  EMPTY_FILTERS,
  billFiltersActive,
  emptyListCopy,
  invoicedParam,
  listFiltersActive,
  serverListParams,
} from '../src/components/serverParams'

const PAGE = { skip: 50, limit: 25 }

test('empty filters produce only pagination params', () => {
  assert.deepEqual(serverListParams(EMPTY_FILTERS, PAGE), { skip: 50, limit: 25 })
})

test('search, status, dates and sort map to portal query params', () => {
  const params = serverListParams(
    { q: 'B-100', status: 'PAID', dateFrom: '2026-01-01', dateTo: '2026-01-31', sort: 'grand_total', order: 'asc' },
    PAGE,
  )
  assert.deepEqual(params, {
    skip: 50,
    limit: 25,
    q: 'B-100',
    status: 'PAID',
    date_from: '2026-01-01',
    date_to: '2026-01-31',
    sort: 'grand_total',
    order: 'asc',
  })
})

test('custom param names support the linens endpoint', () => {
  const params = serverListParams(
    { ...EMPTY_FILTERS, q: 'sheet', status: 'READY' },
    { skip: 0, limit: 50 },
    { searchParam: 'search', dates: false, sort: false },
  )
  assert.deepEqual(params, { skip: 0, limit: 50, search: 'sheet', status: 'READY' })
})

test('invoices use payment_status as the status param', () => {
  const params = serverListParams(
    { ...EMPTY_FILTERS, status: 'PARTIALLY_PAID' },
    { skip: 0, limit: 25 },
    { statusParam: 'payment_status' },
  )
  assert.equal(params.payment_status, 'PARTIALLY_PAID')
  assert.equal('status' in params, false)
})

test('default descending order is omitted unless a sort is chosen', () => {
  const params = serverListParams(EMPTY_FILTERS, PAGE)
  assert.equal('order' in params, false)

  const sorted = serverListParams({ ...EMPTY_FILTERS, sort: 'created_at' }, PAGE)
  assert.equal(sorted.order, 'desc')
})

test('a filtered empty list explains the filter instead of claiming there is no data', () => {
  const empty = { title: 'No payments recorded', detail: 'Receipts recorded against your bills appear here.' }
  const noMatch = { title: 'No payments match these filters', detail: 'Clear or widen the search and date range to see more receipts.' }

  assert.deepEqual(emptyListCopy({ filtersActive: false, empty, filtered: noMatch }), empty)
  assert.deepEqual(emptyListCopy({ filtersActive: true, empty, filtered: noMatch }), noMatch)
})

test('the invoice-state chip is a server filter and reaches the bills query', () => {
  assert.deepEqual(invoicedParam('all'), {})
  assert.deepEqual(invoicedParam('invoiced'), { invoiced: 'true' })
  assert.deepEqual(invoicedParam('uninvoiced'), { invoiced: 'false' })

  assert.equal(billFiltersActive(false, 'all'), false)
  assert.equal(billFiltersActive(true, 'all'), true)
  assert.equal(billFiltersActive(false, 'invoiced'), true)
  assert.equal(billFiltersActive(false, 'uninvoiced'), true)

  // A chip-only filter still means the empty list is a no-match, not "no bills".
  const empty = { title: 'No bills yet', detail: 'Bills from your laundry appear here once they are issued.' }
  const noMatch = { title: 'No bills match these filters', detail: 'Clear or widen the search, invoice state and date range to see more bills.' }
  assert.deepEqual(
    emptyListCopy({ filtersActive: billFiltersActive(false, 'invoiced'), empty, filtered: noMatch }),
    noMatch,
  )
})

test('page-local chip filters count as active filters', () => {
  assert.equal(listFiltersActive(false), false)
  assert.equal(listFiltersActive(false, false), false)
  assert.equal(listFiltersActive(false, true), true)
  assert.equal(listFiltersActive(true, false), true)

  // Linen custody chip: chip-only is still a filtered list.
  const custody = 'laundry'
  assert.equal(listFiltersActive(false, custody !== 'all'), true)
})
