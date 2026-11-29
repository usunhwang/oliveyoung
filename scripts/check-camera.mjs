import fs from 'node:fs'
import vm from 'node:vm'
import assert from 'node:assert/strict'
import { stripTypeScriptTypes } from 'node:module'

const file = fs.readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
const source = file.slice(file.indexOf('const canvas ='))
  .replaceAll('import.meta.env.BASE_URL', "'/'")
  .replace("await import('@mediapipe/tasks-vision')", 'await models')
  .replace("await import('./sword')", 'await swordModels')
const events = new Map()
const callbacks = new Map()
const streams = []
const requests = []
const failures = []
let callbackId = 0
let modelCloses = 0
let swordCreates = 0
let swordInstance
function element() {
  return { hidden: true, disabled: false, attributes: {},
    setAttribute(key, value) { this.attributes[key] = value },
    removeAttribute(key) { delete this.attributes[key] },
  }
}
const canvas = { width: 1280, height: 720, style: { setProperty() {} }, getContext: () => ({}) }
const video = { srcObject: null, videoWidth: 1280, videoHeight: 720,
  async play() {
    const rear = this.srcObject.getVideoTracks()[0].getSettings().facingMode === 'environment'
    this.videoWidth = rear ? 720 : 1280
    this.videoHeight = rear ? 1280 : 720
  },
  requestVideoFrameCallback(fn) { callbacks.set(++callbackId, fn); return callbackId },
  cancelVideoFrameCallback(id) { callbacks.delete(id) },
}
const button = element()
const toggle = element()
const notice = element()
const swordToggle = element()
const panel = element()
const elements = { canvas, video, button, section: panel, p: element(),
  '#sale': element(), '#camera-switch': toggle, '#camera-notice': notice, '#sword-toggle': swordToggle }
const model = { close() { modelCloses++ } }
const context = vm.createContext({
  document: { hidden: false, querySelector: selector => elements[selector],
    addEventListener: (event, fn) => events.set(event, fn),
    removeEventListener: event => events.delete(event),
  },
  window: { addEventListener: (event, fn) => events.set(event, fn), removeEventListener: event => events.delete(event) },
  navigator: { mediaDevices: { async getUserMedia(constraints) {
    assert.ok(streams.every(stream => stream.track.stopped), 'Release old camera before requesting another')
    const facing = constraints.video.facingMode.exact ?? constraints.video.facingMode.ideal
    requests.push(facing)
    if (failures[0] === facing) { failures.shift(); throw new Error('Unavailable camera') }
    const track = { stopped: false, enabled: true,
      stop() { this.stopped = true }, getSettings: () => ({ facingMode: facing }) }
    const stream = { track, getTracks: () => [track], getVideoTracks: () => [track] }
    streams.push(stream)
    return stream
  } } },
  Image: class {}, innerWidth: 390, innerHeight: 844, devicePixelRatio: 2,
  models: { FilesetResolver: { forVisionTasks: async () => ({}) },
    HandLandmarker: { createFromOptions: async () => model }, FaceLandmarker: { createFromOptions: async () => model } },
  swordModels: { SwordMode: { async create(video, canvas, onError) {
    swordCreates++
    swordInstance = { active: false, resets: 0, onError,
      setActive(active) { this.active = active },
      reset() { this.resets++ }, resize() {}, dispose() { this.active = false },
    }
    return swordInstance
  } } },
})
vm.runInContext(stripTypeScriptTypes(source), context)
await button.onclick()
assert.equal(toggle.hidden, false)
assert.equal(callbacks.size, 1)
assert.equal(requests.at(-1), 'user')
assert.equal(vm.runInContext('pixels([{x:.25,y:.5}])[0].x', context), canvas.width * .75)
await swordToggle.onclick()
assert.equal(swordToggle.attributes['aria-pressed'], 'true')
assert.equal(canvas.style.touchAction, 'none')
await swordToggle.onclick()
assert.equal(swordToggle.attributes['aria-pressed'], 'false')
await swordToggle.onclick()
assert.equal(swordCreates, 1, 'Reuse the lazy-loaded sword and segmentation resources')

await toggle.onclick()
assert.equal(requests.at(-1), 'environment')
assert.ok(Math.abs(canvas.width / canvas.height - 720 / 1280) < 1 / canvas.height)
assert.equal(vm.runInContext('pixels([{x:.25,y:.5}])[0].x', context), canvas.width * .25, 'Rear image and overlay use unmirrored coordinates')
assert.equal(callbacks.size, 1, 'Only one frame loop after switching')
assert.equal(swordInstance.active, true, 'Keep sword mode enabled across camera switches')
assert.ok(swordInstance.resets > 0, 'Clear masks and attacks when switching cameras')
await toggle.onclick()
assert.equal(requests.at(-1), 'user')
assert.ok(Math.abs(canvas.width / canvas.height - 1280 / 720) < 1 / canvas.height)
assert.equal(callbacks.size, 1)

const beforeDoubleTap = requests.length
const switching = toggle.onclick()
assert.equal(toggle.disabled, true)
await toggle.onclick()
await switching
assert.equal(requests.length, beforeDoubleTap + 1, 'Ignore repeated taps during switch')
await toggle.onclick()

failures.push('environment')
await toggle.onclick()
assert.deepEqual(requests.slice(-2), ['environment', 'user'])
assert.equal(notice.hidden, false)
assert.equal(callbacks.size, 1, 'Resume original camera on failed switch')
assert.equal(toggle.disabled, false)

failures.push('environment', 'user')
await toggle.onclick()
assert.equal(toggle.hidden, true)
assert.equal(panel.hidden, false)
assert.equal(button.disabled, false)
assert.equal(callbacks.size, 0)
assert.equal(events.size, 0, 'Remove old event listeners before retry')
assert.equal(modelCloses, 2)
await button.onclick()
assert.equal(toggle.hidden, false)
assert.equal(callbacks.size, 1)
await swordToggle.onclick()
swordInstance.onError()
assert.equal(swordToggle.attributes['aria-pressed'], 'false')
await swordToggle.onclick()
assert.equal(swordCreates, 2, 'Recreate failed sword resources when retried')
console.log('Passed camera switching and sword integration checks: front/rear, coordinates, portrait sizing, repeat taps, fallback, mode toggle, cached resources, context recovery, cleanup, and retry.')
