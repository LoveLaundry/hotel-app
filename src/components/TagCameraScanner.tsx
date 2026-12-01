import { useEffect, useRef, useState } from 'react'
import { BrowserQRCodeReader, type IScannerControls } from '@zxing/browser'
import { Camera, CameraOff } from 'lucide-react'

export function TagCameraScanner({ onCode }: { onCode: (value: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const controlsRef = useRef<IScannerControls | null>(null)
  const [active, setActive] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

    void reader.decodeFromVideoDevice(undefined, video, (result, _decodeError, controls) => {
      if (!result || disposed) return
      disposed = true
      controls.stop()
      setActive(false)
      onCode(result.getText())
    }).then((controls) => {
      controlsRef.current = controls
      if (disposed) controls.stop()
    }).catch((caught: unknown) => {
      if (disposed) return
      setActive(false)
      setError(
        caught instanceof Error
          ? `Camera could not start: ${caught.message}`
          : 'Camera could not start. Check permission or enter the tag manually.',
      )
    })

    return () => {
      disposed = true
      controlsRef.current?.stop()
      controlsRef.current = null
    }
  }, [active, onCode])

  return (
    <div className="linen-camera">
      <div className="linen-camera__toolbar">
        <p>Scan the QR label with your device camera. Camera access requires HTTPS or localhost.</p>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => {
            setError(null)
            setActive((current) => !current)
          }}
        >
          {active ? <CameraOff aria-hidden="true" /> : <Camera aria-hidden="true" />}
          {active ? 'Stop camera' : 'Start QR camera'}
        </button>
      </div>
      <video
        ref={videoRef}
        className="linen-camera__video"
        autoPlay
        muted
        playsInline
        aria-label="QR tag camera preview"
        hidden={!active}
      />
      {!active ? (
        <div className="linen-camera__placeholder">
          <Camera aria-hidden="true" />
          <span>Camera is off</span>
        </div>
      ) : null}
      {error ? <p className="linen-camera__error" role="alert">{error}</p> : null}
    </div>
  )
}
