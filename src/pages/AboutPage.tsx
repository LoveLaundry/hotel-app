import { BadgeCheck, Building2, Info, ShieldCheck, Store, WashingMachine, X } from 'lucide-react'
import { appConfig } from '../config/app'
import { useFocusTrap, useEscape } from '../features/feature-pack/hooks'
import { BeyondCredit } from '../ui/BeyondCredit'

export function AboutPage({ onClose }: { onClose?: () => void }) {
  const isShop = appConfig.clientType === 'SHOP'

  // The same content renders inside the dialog; the "Back to portal" action
  // is replaced by the dialog's close control.
  const content = (
    <div className="about-card">
      <div className="about-banner">
        <span className="about-banner-icon" aria-hidden="true">
          <WashingMachine />
        </span>
        <div>
          <h2>Built for daily laundry operations</h2>
          <p>Scoped records, clear handoffs and a focused workspace.</p>
        </div>
      </div>

      <div className="about-brand">
        <span className="about-mark" aria-hidden="true">
          LL
        </span>
        <div>
          <p className="about-name">LoveLaundry</p>
          <p className="about-role">Platform operator</p>
        </div>
        <BadgeCheck size={17} style={{ marginLeft: 'auto', color: 'var(--accent)' }} aria-hidden="true" />
      </div>

      <div className="about-body">
        <p className="auth-kicker">About this portal</p>
        <h1 className="auth-title">{appConfig.title}</h1>
        <p className="auth-subtitle">{appConfig.tagline}</p>

        <p className="about-copy">
          {isShop
            ? 'This portal gives your shop a clear, scoped view of orders, bills and balances with the laundry account you sign in under.'
            : 'This portal gives your property a clear, scoped view of gate passes, linen tags, deliveries, bills, invoices and payments with the laundry account you sign in under.'}
        </p>

        <p className="about-copy">
          It is operated by LoveLaundry as part of its laundry management platform. Records are
          isolated per laundry, and access is issued by your platform administrator.
        </p>

        <dl className="about-meta">
          <div>
            <dt><Info size={12} aria-hidden="true" /> Portal</dt>
            <dd>{appConfig.title}</dd>
          </div>
          <div>
            <dt>
              {isShop ? <Store size={12} aria-hidden="true" /> : <Building2 size={12} aria-hidden="true" />}
              {' '}Account type
            </dt>
            <dd>{isShop ? 'Shop' : 'Hotel'}</dd>
          </div>
          <div>
            <dt>
              <ShieldCheck size={12} aria-hidden="true" /> Operator
            </dt>
            <dd>LoveLaundry</dd>
          </div>
        </dl>
      </div>

      <section className="about-company" aria-labelledby="about-company-title">
        <BeyondCredit size="large" />
        <div>
          <h2 id="about-company-title">About BEYOND Software Creation</h2>
          <p className="about-copy">
            BEYOND Software Creation builds software and digital systems, including the LoveLaundry
            operations platform.
          </p>
        </div>
        <div className="about-creator">
          <h3>About the creator</h3>
          <p>T.D. Rasindu Dulshan Siriwardhana</p>
          <span>Developer and Systems Architect</span>
        </div>
      </section>
    </div>
  )

  const trapRef = useFocusTrap<HTMLDivElement>(true)
  useEscape(true, () => onClose?.())

  return (
    <div className="fp-overlay" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}>
      <div ref={trapRef} className="fp-dialog fp-dialog-wide about-dialog" role="dialog" aria-modal="true" aria-labelledby="about-dialog-title" tabIndex={-1}>
        <div className="fp-drawer-head">
          <h2 id="about-dialog-title">About this portal</h2>
          <button type="button" className="btn btn-ghost fp-icon-button" onClick={onClose} aria-label="Close about">
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="about-dialog-scroll">{content}</div>
      </div>
    </div>
  )
}
