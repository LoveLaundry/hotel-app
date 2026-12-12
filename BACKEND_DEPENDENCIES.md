# Hotel portal backend contract notes

This file records what the deployed hotel portal can call today. The UI does not mock data or invent write workflows.

## Supported by the current client contract

- `POST /client/auth/login`, `GET /client/auth/status`, `GET /client/auth/laundries`, `POST /client/auth/switch`
- `GET /client-portal/summary`
- `GET /client-portal/gate-passes` (`status`, `q`, `date_from`, `date_to`, `sort`, `order`, `skip`, `limit`)
- `GET /client-portal/deliveries` (`status`, `q`, `date_from`, `date_to`, `sort`, `order`, `skip`, `limit`)
- `GET /client-portal/bills` (`payment_status`, `q`, `date_from`, `date_to`, `sort`, `order`, `skip`, `limit`)
- `GET /client-portal/bills/{bill_id}` — includes the bill's `payments` array
- `POST /client-portal/bills/{bill_id}/dispute` — opens an invoice dispute (idempotent via `X-Idempotency-Key`)
- `GET /client-portal/disputes`, `GET /client-portal/disputes/{dispute_id}` — dispute status
- `GET /client-portal/notifications` — client-authorized notification feed
- `GET /client-portal/linens`, `GET /client-portal/linens/{linen_code}`,
  `GET /client-portal/linens/{linen_code}/events`, `POST /client-portal/linens/{linen_code}/scan`
- `GET /api/i/{linen_id}` and `GET /api/i/{linen_id}/qr.svg` — public linen identity pages/QR (proxied by the app's API base)

`GET /client-portal/bills` and its detail response do not include a currency field, so invoice amounts use the default LKR formatting.

## Deliberately not implemented in the frontend

These need backend or authentication changes before a UI can be honest about them:

| Capability | Missing dependency |
|---|---|
| Paying invoices from the hotel portal | Client tokens have no bill-payment write endpoint; payments are recorded by staff in bill-service. The portal shows payment history read-only. |
| Quotation/contract/price-list management, tag minting | Staff-only services reject client tokens. |
| User/access administration and staff reports | Staff-only services reject client tokens. |

No records or actions are fabricated for these capabilities.
