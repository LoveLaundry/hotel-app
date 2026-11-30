import { Link } from 'react-router-dom'
import { Notice, PageHeader } from '../ui/kit'

/**
 * Linen reads are not available with a client token yet. Keep the route so
 * bookmarks do not break, but show the real dependency instead of offering a
 * refresh/retry action that cannot succeed.
 */
export function LinensPage() {
  return (
    <>
      <PageHeader
        title="Linen tags"
        subtitle="Tag tracking is not available in this portal yet"
      />
      <Notice tone="warning" title="Waiting for a client-scoped linen API">
        Neither client-portal implementation exposes linen list or scan-history
        reads for hotel accounts, so no tags or events are shown here. Gate
        passes, deliveries and invoices are unaffected.
      </Notice>
      <div className="fp-page-actions">
        <Link className="btn btn-secondary" to="/gate-passes">View gate passes</Link>
        <Link className="btn btn-secondary" to="/deliveries">View deliveries</Link>
        <Link className="btn btn-secondary" to="/invoices">View invoices</Link>
      </div>
    </>
  )
}
