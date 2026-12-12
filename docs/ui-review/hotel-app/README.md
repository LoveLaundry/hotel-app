# hotel-app UI review

Captured with Playwright (Chromium) against `vite dev` with the API mocked.
Every page was screenshotted at 360px, 768px and 1280px in light and dark
themes: `{360,768,1280}/{light,dark}/<route>.png`.

## Findings and fixes (this pass)

- **Horizontal overflow at 768px on /deliveries and /invoices** — an
  `sr-only` label inside the row-action button was absolutely positioned
  outside the table's scroll container and widened the page. Fixed by making
  `.data-table-wrap` / `.fp-table-viewport` / `.fp-table-wrap`
  `position: relative` so absolute descendants are clipped by the scroller.
- **Touch targets below 44px** — the compact-shell rule set 40px minimums and
  only applied below 768px. Raised to 44px and extended to tablet widths
  (≤1023px, matching the compact navigation breakpoint) and to `select`.
- **TagCameraScanner** — `@zxing/browser` is now imported lazily inside the
  scanner (own ~435 kB chunk, only fetched when the camera starts); added
  camera enumeration + "Switch camera", a torch toggle when the track
  supports it, and the active camera label. Camera permission is requested
  synchronously from the tap that starts scanning (the "Scan session"
  navigation item and the scan-mode cards), because iOS Safari only shows
  the permission prompt while the getUserMedia() call is inside the user
  gesture. Permission-denied, no-camera and busy-camera messages remain, and
  manual tag entry still works without a camera. The scan screens now also
  show a persistent notice when the camera cannot be requested at all — plain
  HTTP (no `navigator.mediaDevices`) or a remembered "Block" decision — with
  the exact steps to fix it, instead of failing silently.
- **RegisterPage** — added show/hide password toggles and
  `aria-invalid`/`aria-describedby` wiring on all three fields.
- **Invoices** — added a "Print invoice" action in the detail view; the
  global `@media print` stylesheet already strips chrome and `.no-print`
  elements are now hidden too.

## Verified already in place

- Route-level `React.lazy` splitting; largest chunk < 500 kB.
- Skip-to-content link, landmarks, `aria-current`, focus-visible rings,
  `prefers-reduced-motion` handling, WCAG AA contrast test
  (`tests/theme-contrast.test.ts`).
- Skeleton/empty/error+Retry states, server-side filters/sort, skip/limit
  pagination with totals on all list pages (shared `FeatureTable`).
- Invoice status chips, payment history and dispute flow in the detail view.
- httpOnly cookie session (no JWT in web storage); login form has full
  inline validation, draft persistence and autocomplete attributes.
