import { useEffect, useState } from 'react'
import {
  cameraBlockerMessage,
  detectCameraBlocker,
  refreshCameraBlocker,
  type CameraBlocker,
} from './camera-permission'

/**
 * Tracks why the camera cannot be requested (if it cannot) so the UI can say
 * so instead of silently failing when the operator taps "Start QR camera".
 * Re-checks when the tab regains focus, because permissions are usually
 * changed in the browser's site settings and then the operator comes back.
 */
export function useCameraBlocker() {
  const [blocker, setBlocker] = useState<CameraBlocker | null>(() => detectCameraBlocker())

  useEffect(() => {
    let cancelled = false
    const check = () => {
      void refreshCameraBlocker().then((next) => {
        if (!cancelled) setBlocker(next)
      })
    }
    check()
    window.addEventListener('focus', check)
    return () => {
      cancelled = true
      window.removeEventListener('focus', check)
    }
  }, [])

  return { blocker, message: cameraBlockerMessage(blocker) }
}
