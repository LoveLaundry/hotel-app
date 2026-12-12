import { useCallback, useEffect, useRef, useState } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { Camera, CameraOff, Flashlight, FlashlightOff, RefreshCw, ScanLine } from 'lucide-react'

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

interface CameraDevice {
  deviceId: string
  label: string
}

function streamFromVideo(video: HTMLVideoElement | null): MediaStream | null {
  return video?.srcObject instanceof MediaStream ? video.srcObject : null
}

export function TagCameraScanner({ onCode }: { onCode: (value: string) => void }) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const controlsRef = useRef<IScannerControls | null>(null)
  const onCodeRef = useRef(onCode)
  const lastCodeRef = useRef<string | null>(null)
  const cooldownUntilRef = useRef(0)
  const deviceIndexRef = useRef(0)
  const devicesRef = useRef<CameraDevice[]>([])
  const [active, setActive] = useState(false)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastScanned, setLastScanned] = useState<string | null>(null)
  const [devices, setDevices] = useState<CameraDevice[]>([])
  const [deviceIndex, setDeviceIndex] = useState(0)
  const [torch, setTorch] = useState(false)
  const [torchSupported, setTorchSupported] = useState(false)

  useEffect(() => { onCodeRef.current = onCode })
  useEffect(() => { deviceIndexRef.current = deviceIndex }, [deviceIndex])

  const refreshDevices = useCallback(async () => {
    try {
      const all = await navigator.mediaDevices?.enumerateDevices?.()
      const videos = (all ?? []).filter((d) => d.kind === 'videoinput')
      if (videos.length > 0) {
        const list = videos.map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }))
        devicesRef.current = list
        setDevices(list)
      }
    } catch {
      // Enumeration is best-effort; decoding still works without labels.
    }
  }, [])

  const start = useCallback(async () => {
    const video = videoRef.current
    if (!video) {
      setError('Camera preview is unavailable. Use manual tag entry instead.')
      return
    }

    let disposed = false
    setError(null)
    setStarting(true)
    setTorch(false)
    setTorchSupported(false)

    try {
      // @zxing is imported lazily so the scanner code only downloads when a
      // user actually starts the camera, not when the Linens page loads.
      const { BrowserQRCodeReader } = await import('@zxing/browser')
      if (disposed) return
      await refreshDevices()
      const deviceId = devicesRef.current[deviceIndexRef.current]?.deviceId
      const reader = new BrowserQRCodeReader()
      const controls = await reader.decodeFromVideoDevice(
        deviceId || undefined,
        video,
        (result, _decodeError, scanControls) => {
          if (!result || disposed) return
          const text = result.getText()
          const now = Date.now()
          if (now < cooldownUntilRef.current && text === lastCodeRef.current) return
          cooldownUntilRef.current = now + RESCAN_COOLDOWN_MS
          lastCodeRef.current = text
          setLastScanned(text)
          onCodeRef.current(text)
          void scanControls
        },
      )
      if (disposed) {
        controls.stop()
        return
      }
      controlsRef.current = controls
      setStarting(false)

      // Torch is only offered when the active track reports support.
      const stream = streamFromVideo(video)
      const track = stream?.getVideoTracks?.()[0]
      const capabilities = track?.getCapabilities?.() as { torch?: boolean } | undefined
      setTorchSupported(Boolean(capabilities?.torch))
    } catch (caught) {
      if (disposed) return
      setError(explainCameraError(caught))
      setStarting(false)
    }
  }, [refreshDevices])

  const stop = useCallback(() => {
    controlsRef.current?.stop()
    controlsRef.current = null
    setStarting(false)
    setTorch(false)
    setTorchSupported(false)
  }, [])

  useEffect(() => {
    if (!active) return
    void start()
    return () => {
      stop()
    }
    // `devices` intentionally excluded: switching cameras re-triggers `active`
    // via the explicit stop/start cycle in switchCamera below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  useEffect(() => () => stop(), [stop])

  function toggleCamera() {
    if (devices.length < 2) return
    setDeviceIndex((current) => (current + 1) % devices.length)
    // Restart decoding on the next camera.
    stop()
    setActive(false)
    requestAnimationFrame(() => setActive(true))
  }

  async function toggleTorch() {
    const stream = streamFromVideo(videoRef.current)
    const track = stream?.getVideoTracks?.()[0] as
      | (MediaStreamTrack & { applyConstraints?: (c: MediaTrackConstraints) => Promise<void> })
      | undefined
    if (!track?.applyConstraints) return
    const next = !torch
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      setTorch(next)
    } catch {
      setTorchSupported(false)
    }
  }

  return (
    <div className="linen-camera">
      <div className="linen-camera__toolbar">
        <p>
          Scan the QR label with your device camera — scanning is continuous.
          Camera access requires HTTPS or localhost.
        </p>
        <div className="linen-camera__actions">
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
          {active && devices.length > 1 ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={toggleCamera}
              aria-label="Switch camera"
              title="Switch camera"
            >
              <RefreshCw aria-hidden="true" />
              Switch camera
            </button>
          ) : null}
          {active && torchSupported ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void toggleTorch()}
              aria-pressed={torch}
              aria-label={torch ? 'Turn torch off' : 'Turn torch on'}
            >
              {torch ? <FlashlightOff aria-hidden="true" /> : <Flashlight aria-hidden="true" />}
              {torch ? 'Torch off' : 'Torch on'}
            </button>
          ) : null}
        </div>
      </div>
      {active && devices.length > 1 ? (
        <p className="linen-camera__device" role="status">
          Camera: {devices[deviceIndex]?.label ?? `Camera ${deviceIndex + 1}`}
        </p>
      ) : null}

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
