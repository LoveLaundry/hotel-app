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

test('accepts legacy hotel labels still printed on older linen', () => {
  assert.equal(isValidLinenTag('LL-0001'), true)
  assert.equal(isValidLinenTag('LL-7K4P92'), true)
  assert.equal(isValidLinenTag('BSG-00001'), true)
  assert.equal(parseLinenTag('ll-0001'), 'LL-0001')
  assert.equal(parseLinenTag('https://lovelaundry.lk/api/i/LL-0001'), 'LL-0001')
  assert.equal(parseLinenTag('https://lovelaundry.lk/i/BSG-00001'), 'BSG-00001')
})

test('decodes percent-encoded links, wrappers and hash routes', () => {
  assert.equal(parseLinenTag(`https://ll.example/scan?code=${TAG}%20`), TAG)
  assert.equal(parseLinenTag(`https://ll.example/scan?code=${encodeURIComponent(TAG)}`), TAG)
  assert.equal(parseLinenTag(`"${TAG}"`), TAG)
  assert.equal(parseLinenTag(`[${TAG}]`), TAG)
  assert.equal(parseLinenTag(`https://ll.example/#/${TAG}`), TAG)
  assert.equal(parseLinenTag(`\u0002${TAG}\r`), TAG)
  assert.equal(parseLinenTag(`  ${TAG}\n`), TAG)
})

test('rejects invalid checksums and unrelated QR payloads', () => {
  assert.equal(isValidLinenTag('BSG-A0001XY'), false)
  assert.equal(parseLinenTag('https://example.com/home'), null)
  assert.equal(parseLinenTag('Cafe WiFi guest network'), null)
  assert.equal(parseLinenTag('ABCDEFG-0001'), null)
  assert.equal(parseLinenTag(''), null)
})
