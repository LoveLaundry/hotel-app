/** Shared linen wire shapes and display vocabulary for the hotel portal. */

export interface Linen {
  id: string
  linen_id: string
  category?: string | null
  item_type?: string | null
  description?: string | null
  size?: string | null
  color?: string | null
  department?: string | null
  status?: string | null
  condition?: string | null
  wash_count?: number | null
  last_scanned_date?: string | null
}

export interface LinenEvent {
  id: string
  action: string
  user?: string | null
  actor_side?: string | null
  from_status?: string | null
  to_status: string
  notes?: string | null
  timestamp: string
}

export const LINEN_STATUS_OPTIONS = [
  { value: 'IN_STOCK', label: 'In stock' },
  { value: 'COLLECTED', label: 'Collected' },
  { value: 'AT_LAUNDRY', label: 'At laundry' },
  { value: 'WASHING', label: 'Washing' },
  { value: 'DRYING', label: 'Drying' },
  { value: 'PRESSING', label: 'Pressing' },
  { value: 'READY', label: 'Ready' },
  { value: 'DELIVERED', label: 'Delivered to hotel' },
  { value: 'AT_CLIENT', label: 'Back at hotel' },
  { value: 'MISSING', label: 'Missing' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'RETIRED', label: 'Retired' },
]

/** Scan events store the canonical action name (`linen_out` is journalled as
 * `collect`), so labels must cover both spellings. */
export const ACTION_LABELS: Record<string, string> = {
  collect: 'Record linen outbound',
  linen_out: 'Record linen outbound',
  confirm_receipt: 'Confirm receipt',
  receive: 'Received at laundry',
  start_wash: 'Start wash',
  complete_wash: 'Complete wash',
  press: 'Press',
  ready: 'Ready',
  deliver: 'Delivered to hotel',
  restock: 'Restock',
  mark_missing: 'Mark missing',
  mark_damaged: 'Mark damaged',
  retire: 'Retire',
}

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action.replaceAll('_', ' ')
}

export function statusLabel(status: string): string {
  return LINEN_STATUS_OPTIONS.find((option) => option.value === status)?.label
    ?? status.replaceAll('_', ' ').toLowerCase().replace(/^./, (char) => char.toUpperCase())
}
