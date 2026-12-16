/** Shapes of the hotel portal invoice endpoints (`/client-portal/invoices`). */

export interface Invoice {
  id: string
  invoice_no: string
  client_name?: string
  bill_ids: string[]
  bill_count: number
  total_amount: number
  total_paid: number
  total_outstanding: number
  status: string
  payment_status?: string
  has_open_dispute?: boolean
  date_from?: string | null
  date_to?: string | null
  notes?: string | null
  created_at: string
}

export interface InvoiceBillItem {
  item_name: string
  unit_price: number
  quantity: number
  line_total: number
  piece_count?: number
  unit?: string
}

export interface InvoiceBill {
  id: string
  manual_bill_number?: string | null
  created_at: string
  items?: InvoiceBillItem[]
  total_quantity?: number
  grand_total: number
  paid_amount: number
  balance: number
  payment_status?: string
}

export interface InvoicePayment {
  id: string
  bill_id?: string
  amount: number
  payment_date: string
  payment_method?: string
  reference?: string
  status?: string
  reversed_at?: string | null
}

export interface InvoiceDetail extends Invoice {
  bills: InvoiceBill[]
  payments?: InvoicePayment[]
}
