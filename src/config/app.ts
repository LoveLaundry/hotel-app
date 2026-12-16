export interface NavItem {
  path: string
  label: string
  /** Sidebar grouping, in the order the sections first appear. */
  section: string
  /** The real endpoint this screen will consume. */
  endpoint: string
  blurb: string
}

export const appConfig = {
  title: 'Hotel Desk',
  tagline: 'Gate passes, linens, deliveries, bills, invoices and payments in one place',
  authKind: 'client' as 'staff' | 'client',
  /** /client/auth/login — the only sign-in this app may call. */
  /** Hotel side of the business; sent at sign-in so a shared username cannot be confused with a shop login. */
  clientType: 'HOTEL' as 'SHOP' | 'HOTEL',
  loginPath: '/client/auth/login',
  statusPath: '/client/auth/status',
  nav: [
    {
      "path": "/",
      "section": "Operations",
      "label": "Overview",
      "endpoint": "GET /client-portal/summary",
      "blurb": "This month at a glance: pieces in, pieces out, amount due."
    },
    {
      "path": "/gate-passes",
      "section": "Operations",
      "label": "Gate passes",
      "endpoint": "GET /client-portal/gate-passes",
      "blurb": "Every collection from your property, with piece counts."
    },
    {
      "path": "/linens",
      "section": "Operations",
      "label": "Linen tags",
      "endpoint": "GET /client-portal/linens",
      "blurb": "Your tagged linen, live status, and scan history per tag."
    },
    {
      "path": "/scan",
      "section": "Operations",
      "label": "Scan session",
      "endpoint": "POST /client-portal/linens/{id}/scan",
      "blurb": "Batch scan linen leaving for the laundry or coming back to the hotel."
    },
    {
      "path": "/deliveries",
      "section": "Operations",
      "label": "Incoming deliveries",
      "endpoint": "GET /client-portal/deliveries",
      "blurb": "Laundry deliveries received at your property, and what was short."
    },
    {
      "path": "/bills",
      "section": "Billing",
      "label": "Bills",
      "endpoint": "GET /client-portal/bills",
      "blurb": "Every charge from your laundry, and whether it has been invoiced."
    },
    {
      "path": "/invoices",
      "section": "Billing",
      "label": "Invoices",
      "endpoint": "GET /client-portal/invoices",
      "blurb": "Bills grouped into the invoice documents sent to you."
    },
    {
      "path": "/payments",
      "section": "Billing",
      "label": "Payments",
      "endpoint": "GET /client-portal/payments",
      "blurb": "Receipts recorded against your bills, and who they settled."
    },
    {
      "path": "/statement",
      "section": "Billing",
      "label": "Statement",
      "endpoint": "GET /client-portal/statement",
      "blurb": "Invoices issued and receipts recorded for a period."
    },
    {
      "path": "/notifications",
      "section": "Account",
      "label": "Notifications",
      "endpoint": "GET /client-portal/notifications",
      "blurb": "Outstanding invoices, ready collections and deliveries on the way."
    }
  ] as NavItem[],
}
