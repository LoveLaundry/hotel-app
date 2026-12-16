import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight, Compass } from 'lucide-react'
import { appConfig } from '../config/app'
import { PageHeader } from '../ui/kit'

export function NotFoundPage() {
  const location = useLocation()
  return (
    <>
      <PageHeader title="Page not found" subtitle="That route is not part of this portal" />
      <div className="panel panel-pad fp-not-found">
        <Compass size={28} aria-hidden="true" />
        <p>The address you opened does not match an available hotel workspace page.</p>
        <p className="fp-not-found__path">{location.pathname}</p>

        <p className="fp-not-found__label">Try one of these</p>
        <ul className="fp-not-found__links">
          {appConfig.nav.map((item) => (
            <li key={item.path}>
              <Link to={item.path}>
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.blurb}</small>
                </span>
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>

        <Link to="/" className="btn btn-primary">Return to overview</Link>
      </div>
    </>
  )
}
