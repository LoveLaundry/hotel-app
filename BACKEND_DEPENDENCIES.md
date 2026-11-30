# Hotel portal backend contract notes

This file records what the deployed hotel portal can call today. The UI does not mock data or invent write workflows.

## Supported by the current client contract

- `POST /client/auth/login`, `GET /client/auth/status`, `GET /client/auth/laundries`, `POST /client/auth/switch`
- `GET /client-portal/summary`
- `GET /client-portal/gate-passes` (`status`, `skip`, `limit`)
- `GET /client-portal/deliveries` (`status`, `skip`, `limit`)
- `GET /client-portal/bills` (`payment_status`, `skip`, `limit`)
- `GET /client-portal/bills/{bill_id}`
- Optional public identity links only when `VITE_IDENTITY_API_URL` is configured: `/i/{linen_id}` and `/i/{linen_id}/qr.svg`

`GET /client-portal/bills` and its detail response do not include a currency field, so invoice amounts use the default LKR formatting.

## Deliberately not implemented in the frontend

These need backend or authentication changes before a UI can be honest about them:

| Capability | Missing dependency |
|---|---|
| Linen tag list and scan history | No client-scoped `GET /client-portal/linens` or `GET /client-portal/linens/{code}/events` exists in either client-portal implementation. The Linen Tags route keeps a retryable error state rather than showing invented rows. |
| Server-side search/date/sort on lists | Only `status`, `skip` and `limit` are documented for hotel lists. Search, date range and sorting are labelled as page-local. |
| Paying, disputing or creating invoices/gate passes/deliveries | No client write endpoint exists; client tokens have no staff capabilities. |
| Quotation/contract/price-list management, tag minting, scan writes | Staff-only services reject client tokens. |
| User/access administration and staff reports | Staff-only services reject client tokens. |
| Backend-backed notification inbox | Production has a staff/notification inbox; deployed client apps have no authorized client endpoint. The notification bell is derived from local sign-in, refresh and queue events only. |
| Payment history on invoices | Detail responses do not include payment records. |
| Live QR/links by default | `/api/i` is not proxied by the bundled nginx or Vercel configuration; links are rendered only with an explicit identity URL. |

No records or actions are fabricated for these capabilities.
