/** Structured tags are checksummed; legacy hotel tags are still printed on
 * older linen and are resolved by the client portal by exact code. */
const STRUCTURED_TAG = /^([A-Z]{2}[A-Z0-9]{1,5})-([A-Z])(\d{4})([A-Z]{2})$/
const TAG_IN_TEXT = /\b[A-Z]{2}[A-Z0-9]{1,5}-[A-Z]\d{4}[A-Z]{2}\b/i

/** Legacy labels such as LL-0001, LL-7K4P92 and BSG-00001. The server keeps
 * the same list; anything else is a bad read and never reaches the API. */
const LEGACY_TAG = /^(?:LL-[A-Z0-9]{4,12}|[A-Z]{2,5}-\d{4,8})$/
const LEGACY_TAG_IN_TEXT = /\b(?:LL-[A-Z0-9]{4,12}|[A-Z]{2,5}-\d{4,8})\b/i

const CODE_PARAM = /[?&#](?:code|linen_id|linen|tag|id)=([^&#\s]+)/i
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g
const WRAPPERS = /^[\s"'`<([{]+|[\s"'`>)[\]}]+$/g

function checkLetters(base: string): string {
  const text = base.replace(/-/g, '').toUpperCase()
  let total = 0
  for (let index = 0; index < text.length; index += 1) {
    total += (index + 1) * text.charCodeAt(index)
  }
  const value = total % 676
  return String.fromCharCode(65 + Math.floor(value / 26), 65 + (value % 26))
}

export function isValidLinenTag(value: string): boolean {
  const code = value.trim().toUpperCase()
  if (LEGACY_TAG.test(code)) return true

  const match = STRUCTURED_TAG.exec(code)
  if (!match) return false
  const [, prefix, series, digits, check] = match
  const number = Number(digits)
  return number >= 1 && number <= 9999 && check === checkLetters(`${prefix}-${series}${digits}`)
}

function percentDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function cleanCandidate(value: string): string {
  return value.replace(CONTROL_CHARS, ' ').replace(WRAPPERS, '').trim().toUpperCase()
}

/** Turn a camera/manual payload into the code the client portal expects.
 *
 * Tags arrive as bare codes, public identity links (`/api/i/LL-0001`), deep
 * links with a code query param, or with keyboard-wedge/control characters.
 * A partly-read label still identifies the piece, so an embedded tag is
 * extracted before giving up. */
export function parseLinenTag(raw: string): string | null {
  const original = (raw ?? '').replace(CONTROL_CHARS, ' ').trim()
  if (!original) return null

  const param = CODE_PARAM.exec(original)
  let candidate = original
  if (param) {
    candidate = percentDecode(param[1])
  } else if (/^(?:https?:\/\/|www\.)/i.test(original)) {
    // The tag is the last path segment; a query string or fragment belongs to
    // the link, not to the tag. Embedded-token matching below also covers
    // hash-router links such as `/#/BSG-A0001XL`.
    const withoutQuery = original.split(/[?#]/)[0]
    const segments = withoutQuery.split('/').filter(Boolean)
    if (segments.length) candidate = percentDecode(segments[segments.length - 1])
  }

  const cleaned = cleanCandidate(candidate)
  if (isValidLinenTag(cleaned)) return cleaned

  const upper = original.toUpperCase()
  const embeddedStructured = TAG_IN_TEXT.exec(upper)?.[0]
  if (embeddedStructured && isValidLinenTag(embeddedStructured)) return embeddedStructured.toUpperCase()

  const embeddedLegacy = LEGACY_TAG_IN_TEXT.exec(upper)?.[0]
  return embeddedLegacy ? embeddedLegacy.toUpperCase() : null
}
