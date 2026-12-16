export interface NavItem {
  path: string
  label: string
  /** The real endpoint this screen will consume. */
  endpoint: string
  blurb: string
}

export const appConfig = {
  title: 'Hotel Desk',
  tagline: 'Gate passes, linens, deliveries and invoices in one place',
  authKind: 'client' as 'staff' | 'client',
  /** /client/auth/login — the only sign-in this app may call. */
  /** Hotel side of the business; sent at sign-in so a shared username cannot be confused with a shop login. */
  clientType: 'HOTEL' as 'SHOP' | 'HOTEL',
  loginPath: '/client/auth/login',
  statusPath: '/client/auth/status',
  nav: [
    {
      "path": "/",
      "label": "Overview",
      "endpoint": "GET /client-portal/summary",
      "blurb": "This month at a glance: pieces in, pieces out, amount due."
    },
    {
      "path": "/gate-passes",
      "label": "Gate passes",
      "endpoint": "GET /client-portal/gate-passes",
      "blurb": "Every collection from your property, with piece counts."
    },
    {
      "path": "/linens",
      "label": "Linen tags",
      "endpoint": "GET /client-portal/linens",
      "blurb": "Your tagged linen, live status, and scan history per tag."
    },
    {
      "path": "/scan",
      "label": "Scan session",
      "endpoint": "POST /client-portal/linens/{id}/scan",
      "blurb": "Batch scan linen leaving for the laundry or coming back to the hotel."
    },
    {
      "path": "/deliveries",
      "label": "Incoming deliveries",
      "endpoint": "GET /client-portal/deliveries",
      "blurb": "Laundry deliveries received at your property, and what was short."
    },
    {
      "path": "/invoices",
      "label": "Invoices",
      "endpoint": "GET /client-portal/bills",
      "blurb": "Invoices and their settlement status."
    },
    {
      "path": "/notifications",
      "label": "Notifications",
      "endpoint": "GET /client-portal/notifications",
      "blurb": "Outstanding invoices, ready collections and deliveries on the way."
    }
  ] as NavItem[],
}
