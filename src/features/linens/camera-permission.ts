/** Why the camera cannot be requested on this page, if it cannot. */
export type CameraBlocker = 'insecure' | 'unsupported' | 'denied'

/**
 * Check, without prompting, whether this page can even ask for a camera.
 *
 * `insecure` is the common one on phones: browsers only expose
 * `navigator.mediaDevices` on HTTPS or localhost, so a page opened at
 * `http://192.168.x.x:5173` never shows a permission prompt at all.
 */
export function detectCameraBlocker(): CameraBlocker | null {
  if (typeof window === 'undefined') return null
  if (!window.isSecureContext) return 'insecure'
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  if (!media?.getUserMedia) return 'unsupported'
  return null
}

/** Explain a blocker in terms the operator can act on. */
export function cameraBlockerMessage(blocker: CameraBlocker | null): string | null {
  switch (blocker) {
    case 'insecure':
      return 'This page was opened over plain HTTP, where browsers hide camera access and never show a permission prompt. Open the app over HTTPS — or on this device at http://localhost — then tap Start QR camera. Typing the tag still works.'
    case 'unsupported':
      return 'This browser does not expose camera access on this page. Try a current Chrome, Safari or Firefox over HTTPS, or type the tag manually.'
    case 'denied':
      return 'Camera is blocked for this site, so the browser will not ask again. Open the padlock (or site settings) next to the address, set Camera to Allow, then reload the page and tap Start QR camera. Typing the tag still works.'
    default:
      return null
  }
}

/**
 * Ask the browser for the current camera permission state, including a
 * previous "Block" decision that is remembered per origin.
 */
export async function refreshCameraBlocker(): Promise<CameraBlocker | null> {
  const base = detectCameraBlocker()
  if (base) return base
  try {
    if (!navigator.permissions?.query) return null
    const status = await navigator.permissions.query({ name: 'camera' as PermissionName })
    return status.state === 'denied' ? 'denied' : null
  } catch {
    // Some browsers refuse to answer this query; treat it as "unknown".
    return null
  }
}

/**
 * Ask the browser for camera access from inside a real user gesture.
 *
 * Call this synchronously from a click/tap handler (for example the "Scan
 * session" navigation item). iOS Safari only shows the camera permission
 * prompt while the call is tied to that gesture; once the user allows it, the
 * browser remembers the decision for the origin. The probe stream is released
 * immediately so the camera is not left running while the page loads.
 */
export function promptForCameraPermission(): Promise<void> {
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  if (!media?.getUserMedia) return Promise.resolve()

  try {
    return media
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then((stream) => {
        stream.getTracks().forEach((track) => track.stop())
      })
      .catch(() => {
        // Denial and blocked-permission errors are explained by the scanner
        // when the operator actually tries to start it.
      })
  } catch {
    // Insecure contexts and browsers without getUserMedia are handled by the
    // scanner's "camera needs HTTPS" message.
    return Promise.resolve()
  }
}
