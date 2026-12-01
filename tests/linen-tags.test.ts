import assert from 'node:assert/strict'
import test from 'node:test'

import { isValidLinenTag, parseLinenTag } from '../src/features/linens/tag-parser'

const TAG = 'BSG-A0001XL'

test('parses valid linen tags from camera payloads and identity links', () => {
  assert.equal(isValidLinenTag(TAG), true)
  assert.equal(parseLinenTag(TAG.toLowerCase()), TAG)
  assert.equal(parseLinenTag(`https://lovelaundry.lk/i/${TAG}`), TAG)
  assert.equal(parseLinenTag(`https://lovelaundry.lk/scan?code=${TAG}`), TAG)
  assert.equal(parseLinenTag(`LoveLaundry linen ${TAG} king bedsheet`), TAG)
})

test('rejects invalid checksums and unrelated QR payloads', () => {
  assert.equal(isValidLinenTag('BSG-A0001XY'), false)
  assert.equal(parseLinenTag('https://example.com/home'), null)
  assert.equal(parseLinenTag('LL-A1B2C3'), null)
})
