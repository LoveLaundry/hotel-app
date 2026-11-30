import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'
import { PageHeader } from '../ui/kit'

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" subtitle="That route is not part of this portal" />
      <div className="panel panel-pad fp-not-found">
        <Compass size={28} aria-hidden="true" />
        <p>The address you opened does not match an available hotel workspace page.</p>
        <Link to="/" className="btn btn-primary">Return to overview</Link>
      </div>
    </>
  )
}
