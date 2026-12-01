const STRUCTURED_TAG = /^([A-Z]{2}[A-Z0-9]{1,5})-([A-Z])(\d{4})([A-Z]{2})$/
const TAG_IN_TEXT = /\b[A-Z]{2}[A-Z0-9]{1,5}-[A-Z]\d{4}[A-Z]{2}\b/i
const CODE_PARAM = /[?&#](?:code|linen_id|linen|tag|id)=([^&#\s]+)/i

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
  const match = STRUCTURED_TAG.exec(value.trim().toUpperCase())
  if (!match) return false
  const [, prefix, series, digits, check] = match
  const number = Number(digits)
  return number >= 1 && number <= 9999 && check === checkLetters(`${prefix}-${series}${digits}`)
}

export function parseLinenTag(raw: string): string | null {
  const original = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  if (!original) return null

  const param = CODE_PARAM.exec(original)
  let candidate = param?.[1] ?? original
  if (!param && /^(?:https?:\/\/|www\.)/i.test(original)) {
    try {
      const url = new URL(original.startsWith('www.') ? `https://${original}` : original)
      candidate = url.pathname.split('/').filter(Boolean).at(-1) ?? original
    } catch {
      candidate = original
    }
  }

  candidate = candidate.replace(/^[\s"'`<([{]+|[\s"'`>)[\]}]+$/g, '').trim().toUpperCase()
  if (isValidLinenTag(candidate)) return candidate

  const embedded = TAG_IN_TEXT.exec(original.toUpperCase())?.[0]
  return embedded && isValidLinenTag(embedded) ? embedded : null
}
