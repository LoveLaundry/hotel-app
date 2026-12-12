import assert from 'node:assert/strict'
import test from 'node:test'

import {
  cameraBlockerMessage,
  detectCameraBlocker,
  promptForCameraPermission,
  refreshCameraBlocker,
} from '../src/features/linens/camera-permission'

function setWindow(isSecureContext: boolean) {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { isSecureContext },
  })
}

test('asks getUserMedia once and releases the probe stream immediately', async () => {
  const calls: MediaStreamConstraints[] = []
  let stopped = 0
  const fakeNavigator = {
    mediaDevices: {
      getUserMedia: async (constraints: MediaStreamConstraints) => {
        calls.push(constraints)
        return {
          getTracks: () => [{ stop: () => { stopped += 1 } }],
        } as unknown as MediaStream
      },
    },
  }
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: fakeNavigator,
  })

  await promptForCameraPermission()

  assert.equal(calls.length, 1)
  assert.equal(calls[0].audio, false)
  assert.deepEqual(calls[0].video, { facingMode: { ideal: 'environment' } })
  assert.equal(stopped, 1)
})

test('does nothing when the browser has no getUserMedia', async () => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {},
  })

  await promptForCameraPermission()
})

test('detects a plain-HTTP page as insecure before any prompt is attempted', () => {
  setWindow(false)
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => ({}) } },
  })

  assert.equal(detectCameraBlocker(), 'insecure')
  assert.match(cameraBlockerMessage('insecure') ?? '', /HTTPS/)
})

test('detects a secure page that has no camera API', () => {
  setWindow(true)
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {},
  })

  assert.equal(detectCameraBlocker(), 'unsupported')
})

test('reports no blocker when mediaDevices exists in a secure context', () => {
  setWindow(true)
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { mediaDevices: { getUserMedia: async () => ({}) } },
  })

  assert.equal(detectCameraBlocker(), null)
  assert.equal(cameraBlockerMessage(null), null)
})

test('detects a remembered "block" decision from the permission state', async () => {
  setWindow(true)
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: { getUserMedia: async () => ({}) },
      permissions: {
        query: async () => ({ state: 'denied' }),
      },
    },
  })

  assert.equal(await refreshCameraBlocker(), 'denied')
  assert.match(cameraBlockerMessage('denied') ?? '', /padlock|site settings/i)
})

test('reports no blocker when the permission is prompt or granted', async () => {
  setWindow(true)
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: { getUserMedia: async () => ({}) },
      permissions: {
        query: async () => ({ state: 'prompt' }),
      },
    },
  })

  assert.equal(await refreshCameraBlocker(), null)
})

test('swallows a denied permission so navigation still works', async () => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => {
          throw new DOMException('blocked', 'NotAllowedError')
        },
      },
    },
  })

  await assert.doesNotReject(promptForCameraPermission())
})
