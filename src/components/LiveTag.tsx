import { useState } from 'react'
import { Copy, ExternalLink, QrCode } from 'lucide-react'
import { useFeatures } from '../features/feature-pack/context'
import { copyText } from '../features/feature-pack/utils'

type LiveTagProps = {
  linenId: string
  compact?: boolean
  className?: string
}

/**
 * A tag identifier is always useful. The QR/live link defaults to the
 * same-origin `/api` prefix, which the shipped nginx and Vercel configs proxy
 * to bill-service's `/api/i/{linen_id}` identity routes. Set
 * VITE_IDENTITY_API_URL to an absolute service origin (e.g.
 * `https://bill-service.example.com/api`) only when the app is served
 * somewhere those proxies do not reach; the img onError fallback keeps the
 * tag usable when the endpoint is unreachable.
 */
const IDENTITY_BASE = (import.meta.env.VITE_IDENTITY_API_URL || '/api').replace(/\/+$/, '')

export function LiveTag({ linenId, compact = false, className }: LiveTagProps) {
  const { notify } = useFeatures()
  const [failed, setFailed] = useState(false)
  const id = linenId.trim()
  if (!id) return null

  const liveHref = `${IDENTITY_BASE}/i/${encodeURIComponent(id)}`
  const qrSrc = `${liveHref}/qr.svg`

  async function copyId() {
    const ok = await copyText(id)
    notify(ok ? 'Tag ID copied.' : 'Clipboard is unavailable in this browser.', ok ? 'success' : 'error')
  }

  return (
    <div className={['live-tag', compact && 'is-compact', className].filter(Boolean).join(' ')}>
      {IDENTITY_BASE && !failed ? (
        <a
          href={qrSrc}
          className="live-tag__qr"
          target="_blank"
          rel="noreferrer"
          aria-label={`Open QR code for tag ${id}`}
        >
          <img
            src={qrSrc}
            alt=""
            width={compact ? 36 : 64}
            height={compact ? 36 : 64}
            onError={() => setFailed(true)}
          />
        </a>
      ) : (
        <span className="live-tag__qr is-empty" aria-hidden="true">
          <QrCode size={compact ? 16 : 22} />
        </span>
      )}

      <div className="live-tag__meta">
        <code className="live-tag__code">{id}</code>
        {IDENTITY_BASE ? (
          <a href={liveHref} target="_blank" rel="noreferrer" className="live-tag__link">
            Open live tag <ExternalLink size={12} aria-hidden="true" />
          </a>
        ) : (
          <span className="live-tag__hint">QR endpoint not configured for this portal</span>
        )}
        {failed && IDENTITY_BASE ? <span className="live-tag__hint">QR image unavailable</span> : null}
      </div>

      <button type="button" className="live-tag__copy" onClick={() => void copyId()} aria-label={`Copy tag ID ${id}`}>
        <Copy size={13} aria-hidden="true" />
      </button>
    </div>
  )
}
