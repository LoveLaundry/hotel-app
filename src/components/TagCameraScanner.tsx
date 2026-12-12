import { useEffect, useRef, useState } from 'react'
import { BrowserQRCodeReader, type IScannerControls } from '@zxing/browser'
import { Camera, CameraOff, ScanLine } from 'lucide-react'

/** Same-tag re-reads are ignored for this long so one label held in front of
 * the lens registers once, while a deliberate rescan still works. */
const RESCAN_COOLDOWN_MS = 1800

function explainCameraError(caught: unknown): string {
  const name = caught instanceof Error ? caught.name : ''
  if (name === 'NotAllowedError') {
    return 'Camera blocked. Allow camera access in your browser settings (padlock icon → Camera), then try again. Manual tag entry still works.'
  }
  if (name === 'NotFoundError') return 'No camera found on this device. Enter the tag manually instead.'
  if (name === 'NotReadableError') return 'Camera is in use by another app. Close it and retry, or enter the tag manually.'
  return caught instanceof Error && caught.message
    ? `Camera could not start: ${caught.message}`
    : 'Camera could not start. Check permission or enter the tag manually.'
}

export function TagCameraScanner({ onCode }: { onCode: (value: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const controlsRef = useRef<IScannerControls | null>(null)
  const onCodeRef = useRef(onCode)
  const lastCodeRef = useRef<string | null>(null)
  const cooldownUntilRef = useRef(0)
  const [active, setActive] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastScanned, setLastScanned] = useState<string | null>(null)

  useEffect(() => { onCodeRef.current = onCode })

  useEffect(() => {
    if (!active) return
    const video = videoRef.current
    if (!video) {
      setActive(false)
      setError('Camera preview is unavailable. Use manual tag entry instead.')
      return
    }

    let disposed = false
    const reader = new BrowserQRCodeReader()
    setError(null)
    setStarting(true)

    void reader.decodeFromVideoDevice(undefined, video, (result, _decodeError, controls) => {
      if (!result || disposed) return
      const text = result.getText()
      const now = Date.now()
      if (now < cooldownUntilRef.current && text === lastCodeRef.current) return
      cooldownUntilRef.current = now + RESCAN_COOLDOWN_MS
      lastCodeRef.current = text
      setLastScanned(text)
      onCodeRef.current(text)
      void controls
    }).then((controls) => {
      if (disposed) {
        controls.stop()
        return
      }
      controlsRef.current = controls
      setStarting(false)
    }).catch((caught: unknown) => {
      if (disposed) return
      setActive(false)
      setStarting(false)
      setError(explainCameraError(caught))
    })

    return () => {
      disposed = true
      controlsRef.current?.stop()
      controlsRef.current = null
      setStarting(false)
    }
  }, [active])

  useEffect(() => () => {
    controlsRef.current?.stop()
    controlsRef.current = null
  }, [])

  return (
    <div className="linen-camera">
      <div className="linen-camera__toolbar">
        <p>
          Scan the QR label with your device camera — scanning is continuous.
          Camera access requires HTTPS or localhost.
        </p>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            setError(null)
            setLastScanned(null)
            setActive((current) => !current)
          }}
        >
          {active ? <CameraOff aria-hidden="true" /> : <Camera aria-hidden="true" />}
          {active ? 'Stop camera' : 'Start QR camera'}
        </button>
      </div>

      <div className="linen-camera__stage">
        <video
          ref={videoRef}
          className="linen-camera__video"
          autoPlay
          muted
          playsInline
          aria-label="QR tag camera preview"
          hidden={!active}
        />
        {active ? (
          <div className="linen-camera__viewfinder" aria-hidden="true">
            <span className="linen-camera__corner linen-camera__corner--tl" />
            <span className="linen-camera__corner linen-camera__corner--tr" />
            <span className="linen-camera__corner linen-camera__corner--bl" />
            <span className="linen-camera__corner linen-camera__corner--br" />
            <span className="linen-camera__scanline" />
          </div>
        ) : null}
        {active && starting ? (
          <div className="linen-camera__starting">
            <Camera aria-hidden="true" />
            <span>Starting camera…</span>
          </div>
        ) : null}
        {!active ? (
          <div className="linen-camera__placeholder">
            <Camera aria-hidden="true" />
            <span>Camera is off</span>
          </div>
        ) : null}
        {active && lastScanned ? (
          <p className="linen-camera__last" role="status">
            <ScanLine aria-hidden="true" size={12} />
            Last read: <code>{lastScanned}</code>
          </p>
        ) : null}
      </div>

      {error ? <p className="linen-camera__error" role="alert">{error}</p> : null}
    </div>
  )
}
