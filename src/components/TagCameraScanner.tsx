import { useCallback, useEffect, useRef, useState } from 'react'
import type { IScannerControls } from '@zxing/browser'
import { Camera, CameraOff, Flashlight, FlashlightOff, RefreshCw, ScanLine } from 'lucide-react'
import { useCameraBlocker } from '../features/linens/use-camera-access'
import { Notice } from '../ui/kit'

/** Same-tag re-reads are ignored for this long so one label held in front of
 * the lens registers once, while a deliberate rescan still works. */
const RESCAN_COOLDOWN_MS = 1800

function explainCameraError(caught: unknown): string {
  const name = caught instanceof Error ? caught.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Camera blocked. Allow camera access for this site (padlock icon → Camera → Allow), then tap Start QR camera again. Manual tag entry still works.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'No camera found on this device. Enter the tag manually instead.'
  }
  if (name === 'NotReadableError' || name === 'AbortError') {
    return 'Camera is in use by another app. Close it and retry, or enter the tag manually.'
  }
  if (name === 'NotSupportedError') {
    return 'This browser cannot open the camera here. Camera access needs HTTPS or localhost — or type the tag manually.'
  }
  return caught instanceof Error && caught.message
    ? `Camera could not start: ${caught.message}`
    : 'Camera could not start. Check permission or enter the tag manually.'
}

function streamFromVideo(video: HTMLVideoElement | null): MediaStream | null {
  return video?.srcObject instanceof MediaStream ? video.srcObject : null
}

interface CameraDevice {
  deviceId: string
  label: string
}

export interface TagCameraScannerProps {
  onCode: (value: string) => void
  /**
   * A getUserMedia() request that was already made inside the user's tap/click
   * (for example the scan-mode button that opened this screen). The scanner
   * consumes it on mount so the browser permission prompt is never separated
   * from the gesture that asked for it.
   */
  initialStream?: Promise<MediaStream> | null
}

export function TagCameraScanner({ onCode, initialStream = null }: TagCameraScannerProps) {
  const { blocker, message: blockedMessage } = useCameraBlocker()
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const controlsRef = useRef<IScannerControls | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const onCodeRef = useRef(onCode)
  const lastCodeRef = useRef<string | null>(null)
  const cooldownUntilRef = useRef(0)
  const deviceIndexRef = useRef(0)
  const devicesRef = useRef<CameraDevice[]>([])
  const runRef = useRef(0)
  const [active, setActive] = useState(Boolean(initialStream))
  const [starting, setStarting] = useState(Boolean(initialStream))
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

  /**
   * Ask for a camera stream. Must be called synchronously from a click/tap
   * handler: iOS Safari only shows its permission prompt when getUserMedia()
   * runs inside a user gesture, and awaiting the lazy import first loses it.
   */
  const requestStream = useCallback((deviceId?: string): Promise<MediaStream> => {
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!media?.getUserMedia) {
      return Promise.reject(
        new DOMException('Camera access needs a secure HTTPS (or localhost) page.', 'NotSupportedError'),
      )
    }
    const constraints: MediaStreamConstraints = {
      video: deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } },
      audio: false,
    }
    return media.getUserMedia(constraints).catch((caught: unknown) => {
      const name = caught instanceof Error ? caught.name : ''
      // A remembered device may be gone; retry any camera so a denied prompt
      // still surfaces instead of failing on stale constraints.
      if (!deviceId || (name !== 'OverconstrainedError' && name !== 'NotFoundError')) throw caught
      return media.getUserMedia({ video: true, audio: false })
    })
  }, [])

  const stop = useCallback(() => {
    runRef.current += 1
    controlsRef.current?.stop()
    controlsRef.current = null
    streamRef.current?.getTracks?.().forEach((track) => track.stop())
    streamRef.current = null
    setStarting(false)
    setTorch(false)
    setTorchSupported(false)
  }, [])

  const start = useCallback(async (deviceId?: string, provided?: Promise<MediaStream>) => {
    const video = videoRef.current
    if (!video) {
      setError('Camera preview is unavailable. Use manual tag entry instead.')
      return
    }

    const run = ++runRef.current
    controlsRef.current?.stop()
    controlsRef.current = null
    streamRef.current?.getTracks?.().forEach((track) => track.stop())
    streamRef.current = null

    setError(null)
    setStarting(true)
    setTorch(false)
    setTorchSupported(false)

    // Start the permission request before any await. `provided` is also already
    // inside the gesture that opened the screen.
    const pending = provided ?? requestStream(deviceId)

    try {
      // @zxing is imported lazily so the scanner code only downloads when a
      // user actually starts the camera, not when the Linens page loads.
      const [{ BrowserQRCodeReader }, stream] = await Promise.all([
        import('@zxing/browser'),
        pending,
      ])
      if (runRef.current !== run) {
        // A newer start (StrictMode remount or camera switch) owns the camera.
        // Stop this stale stream only if nobody claimed it a moment later.
        queueMicrotask(() => {
          if (stream !== streamRef.current) stream.getTracks().forEach((track) => track.stop())
        })
        return
      }
      streamRef.current = stream

      await refreshDevices()
      if (runRef.current !== run) {
        queueMicrotask(() => {
          if (stream !== streamRef.current) stream.getTracks().forEach((track) => track.stop())
        })
        return
      }

      const reader = new BrowserQRCodeReader()
      const controls = await reader.decodeFromStream(stream, video, (result) => {
        if (!result) return
        const text = result.getText()
        const now = Date.now()
        if (now < cooldownUntilRef.current && text === lastCodeRef.current) return
        cooldownUntilRef.current = now + RESCAN_COOLDOWN_MS
        lastCodeRef.current = text
        setLastScanned(text)
        onCodeRef.current(text)
      })

      if (runRef.current !== run) {
        controls.stop()
        return
      }
      controlsRef.current = controls
      setActive(true)
      setStarting(false)

      // Torch is only offered when the active track reports support.
      const track = stream.getVideoTracks?.()[0]
      const capabilities = track?.getCapabilities?.() as { torch?: boolean } | undefined
      setTorchSupported(Boolean(capabilities?.torch))
    } catch (caught) {
      if (runRef.current !== run) return
      streamRef.current?.getTracks?.().forEach((track) => track.stop())
      streamRef.current = null
      setError(explainCameraError(caught))
      setStarting(false)
      setActive(false)
    }
  }, [refreshDevices, requestStream])

  useEffect(() => {
    if (initialStream) void start(undefined, initialStream)
    return () => {
      stop()
    }
    // `start`/`stop` are stable callbacks; initialStream is fixed for the mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialStream])

  function toggleCamera() {
    if (active) {
      stop()
      setActive(false)
      return
    }
    setError(null)
    setLastScanned(null)
    setActive(true)
    // Called from the click handler so getUserMedia stays inside the gesture.
    void start()
  }

  function toggleCameraSource() {
    if (devices.length < 2) return
    const next = (deviceIndexRef.current + 1) % devices.length
    deviceIndexRef.current = next
    setDeviceIndex(next)
    setLastScanned(null)
    void start(devices[next]?.deviceId)
  }

  async function toggleTorch() {
    const stream = streamRef.current ?? streamFromVideo(videoRef.current)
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
      {blockedMessage ? (
        <Notice
          tone={blocker === 'denied' ? 'warning' : 'danger'}
          title={blocker === 'denied' ? 'Camera is blocked for this site' : 'Camera cannot start on this address'}
        >
          {blockedMessage}
        </Notice>
      ) : null}
      <div className="linen-camera__toolbar">
        <p>
          Scan the QR label with your device camera — scanning is continuous.
          Your browser asks for camera permission the first time you start it.
          Camera access requires HTTPS or localhost.
        </p>
        <div className="linen-camera__actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={toggleCamera}
          >
            {active ? <CameraOff aria-hidden="true" /> : <Camera aria-hidden="true" />}
            {active ? 'Stop camera' : 'Start QR camera'}
          </button>
          {active && devices.length > 1 ? (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={toggleCameraSource}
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
            <span>Waiting for camera permission…</span>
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
