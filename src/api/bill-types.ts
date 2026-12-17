/** Shapes of the hotel portal bill endpoints (`/client-portal/bills`). */

export interface Bill {
  id: string
  manual_bill_number: string | null
  quotation_title: string | null
  quotation_id?: string | null
  hotel_id?: string | null
  created_at: string
  grand_total: number
  paid_amount: number
  balance: number
  payment_status: string
  invoice_id?: string | null
  invoice_no?: string | null
  invoice_payment_status?: string | null
  invoiced_at?: string | null
  has_open_dispute?: boolean
}

export interface BillListResponse {
  total: number
  currency?: string
  items: Bill[]
}

export interface BillPayment {
  id: string
  amount: number
  payment_date: string
  payment_method?: string | null
  reference?: string | null
  status?: string | null
  notes?: string | null
}

export interface BillDetail extends Bill {
  currency?: string
  items: Array<Record<string, unknown>>
  total_amount?: number
  discounts: number
  transport_fee: number
  taxes: number
  additional_charges: number
  notes: string | null
  payments?: BillPayment[]
}

export interface BillDispute {
  id: string
  bill_id: string
  reason: string
  details?: string | null
  amount?: number | null
  status: string
  resolution_note?: string | null
  created_at: string
}
