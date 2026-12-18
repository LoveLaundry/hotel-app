/** Same-tag re-reads are ignored for this long so one label held in front of
 * the lens registers once, while a deliberate rescan still works. */
export const RESCAN_COOLDOWN_MS = 1800

export interface ScanGateState {
  /** The last tag the decoder reported, accepted or ignored. */
  code: string | null
  /** Reads of `code` before this moment are ignored. */
  cooldownUntil: number
}

export const INITIAL_SCAN_GATE: ScanGateState = { code: null, cooldownUntil: 0 }

export interface ScanGateDecision {
  state: ScanGateState
  /** The tag to hand to the operator now, or null for a repeat read. */
  accepted: string | null
}

/**
 * Decide whether one decoder callback is a new read or the same label still in
 * front of the lens.
 *
 * Every read of the same code pushes the cooldown forward. That is what makes
 * a held label register exactly once: without it, the cooldown set by the
 * first read simply expires while the label is still being decoded, and the
 * same tag is reported again every {@link RESCAN_COOLDOWN_MS}. A different
 * code, or the same code after the decoder has not seen it for the whole
 * cooldown, registers normally - so taking the label away and presenting it
 * again still rescans.
 *
 * `text` is null when the decoder saw no QR in the frame; that never changes
 * the state and never registers.
 */
export function nextScanGate(
  state: ScanGateState,
  text: string | null,
  now: number,
): ScanGateDecision {
  if (!text) return { state, accepted: null }

  const cooldownUntil = now + RESCAN_COOLDOWN_MS
  if (text === state.code && now < state.cooldownUntil) {
    return { state: { code: text, cooldownUntil }, accepted: null }
  }
  return { state: { code: text, cooldownUntil }, accepted: text }
}
