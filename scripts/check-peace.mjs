import fs from 'node:fs'
import vm from 'node:vm'
import { stripTypeScriptTypes } from 'node:module'
import assert from 'node:assert/strict'

const file = fs.readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8')
const source = file.slice(file.indexOf('const canvas =')).replaceAll('import.meta.env.BASE_URL', "'/'")
const draws = []
const labels = []
const labelAlphas = []
const ctx = new Proxy({}, { get(target, key) {
  if (key in target) return target[key]
  if (key === 'drawImage') return image => draws.push(image.src)
  if (key === 'fillText') return label => { labels.push(label); labelAlphas.push(ctx.globalAlpha) }
  if (key === 'measureText') return label => ({ width: label.length * 35 })
  if (String(key).startsWith('create')) return () => ({ addColorStop() {} })
  return () => {}
} })
const canvas = { width: 1280, height: 720, getContext: () => ctx }
const elements = { canvas, video: {}, section: {}, button: {}, p: {},
  '#sale': { src: '/sale.png', complete: true, naturalWidth: 1000, naturalHeight: 300 } }
class Image { complete = true; naturalWidth = 1000; naturalHeight = 650 }
const context = vm.createContext({ document: {
  querySelector: s => elements[s],
  createElement: () => {
    const layer = { src: undefined }
    layer.getContext = () => ({
      drawImage(image) { if (this.globalCompositeOperation !== 'destination-in') layer.src = image.src },
    })
    return layer
  },
}, Image, Math })
vm.runInContext(stripTypeScriptTypes(source), context)
const screen = Array.from({ length: 21 }, () => ({ x: 640, y: 420 }))
Object.assign(screen, {
  0: {x:640,y:580}, 4: {x:690,y:430},
  5: {x:680,y:430}, 6: {x:690,y:350}, 7: {x:705,y:280}, 8: {x:720,y:210},
  9: {x:630,y:420}, 10: {x:610,y:340}, 11: {x:590,y:270}, 12: {x:570,y:200},
  13: {x:600,y:440}, 14: {x:580,y:475}, 15: {x:590,y:490}, 16: {x:605,y:455},
  17: {x:565,y:455}, 18: {x:550,y:480}, 19: {x:555,y:495}, 20: {x:570,y:465},
})
const points = screen.map(p => ({ x: 1-p.x/1280, y: p.y/720, z: 0 }))
context.faces = { detectForVideo: () => ({ faceLandmarks: [] }) }
let time = 1000
for (const label of ['Right', 'Left']) for (const side of ['palm', 'back', 'edge']) {
  const sign = (label === 'Right' ? 1 : -1) * (side === 'back' ? 1 : -1)
  const world = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }))
  world[5] = side === 'edge' ? { x:0,y:-2,z:-1 } : { x:-sign,y:-2,z:0 }
  world[17] = side === 'edge' ? { x:0,y:-2,z:1 } : { x:sign,y:-2,z:0 }
  context.hands = { detectForVideo: () => ({ landmarks: [points], worldLandmarks: [world], handedness: [[{ categoryName: label }]] }) }
  draws.length = 0
  vm.runInContext(`render(hands, faces, ${time}); render(hands, faces, ${time+500})`, context)
  assert.equal(draws.includes('/day-two-hearts.png'), side === 'palm', `${label} ${side}: caption`)
  assert.equal(draws.includes('/peace-sale.png'), side === 'palm', `${label} ${side}: new logo`)
  assert.equal(draws.includes('/sale.png'), side === 'back', `${label} ${side}: original effect`)
  time += 1000
}
context.hands = { detectForVideo: () => ({ landmarks: [], worldLandmarks: [], handedness: [] }) }
draws.length = 0
vm.runInContext(`render(hands, faces, ${time})`, context)
assert.equal(draws.some(src => src?.endsWith('.png')), false, 'Removing hands clears overlays')

function fixture(pattern, label = 'Right', palmFacing = true) {
  const p = Array.from({ length: 21 }, () => ({ x: 640, y: 450 }))
  p[0] = { x: 640, y: 600 }
  for (const [finger, base] of [5, 9, 13, 17].entries()) {
    const x = 700 - finger * 60
    const up = pattern[finger + 1] === '1'
    p[base] = { x, y: 450 }
    p[base+1] = { x, y: up ? 350 : 480 }
    p[base+2] = { x, y: up ? 275 : 490 }
    p[base+3] = { x, y: up ? 200 : 460 }
  }
  const thumb = pattern[0] === '1'
  p[1] = { x: 710, y: 530 }
  p[2] = thumb ? { x: 770, y: 480 } : { x: 680, y: 500 }
  p[3] = thumb ? { x: 810, y: 447 } : { x: 650, y: 470 }
  p[4] = thumb ? { x: 850, y: 414 } : { x: 650, y: 450 }
  if (label === 'Left') for (const point of p) point.x = 1280 - point.x
  const sign = (label === 'Right' ? 1 : -1) * (palmFacing ? -1 : 1)
  const world = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }))
  world[5] = { x: -sign, y: -2, z: 0 }
  world[17] = { x: sign, y: -2, z: 0 }
  context.fixturePoints = p
  assert.equal(vm.runInContext('raisedFingers(fixturePoints).map(up => up ? 1 : 0).join(\'\')', context), pattern, `${label}: individual fingers ${pattern}`)
  return { points: p.map(point => ({ x: 1-point.x/1280, y: point.y/720, z: 0 })), world, label }
}
let scenarios = 0
const captionSources = {
  '2일차': '/day-two-hearts.png', '3일차': '/day-three-hearts.png',
  '4일차': '/day-four-hearts.png', '5일차': '/day-five-hearts.png',
  '6일차': '/day-six-hearts.png', '마지막날!!!!!!!!': '/day-final-hearts.png',
}
for (const primaryLabel of ['Left', 'Right']) {
  const secondaryLabel = primaryLabel === 'Left' ? 'Right' : 'Left'
  for (const [patterns, expected] of [
    [['01100'], '2일차'], [['01110'], '3일차'], [['01111'], '4일차'],
    [['11111'], '5일차'], [['11111', '10000'], '6일차'],
    [['11111', '11000'], '마지막날!!!!!!!!'],
    [['10000', '11111'], '6일차'], [['11000', '11111'], '마지막날!!!!!!!!'],
    [['11111', '01000'], '5일차'], [['11111', '01100'], '5일차'],
  ]) {
    const fixtures = patterns.map((pattern, i) => fixture(pattern, i ? secondaryLabel : primaryLabel))
    context.hands = { detectForVideo: () => ({
      landmarks: fixtures.map(hand => hand.points), worldLandmarks: fixtures.map(hand => hand.world),
      handedness: fixtures.map(hand => [{ categoryName: hand.label }]),
    }) }
    labels.length = 0
    draws.length = 0
    time += 1000
    vm.runInContext(`render(hands, faces, ${time}); render(hands, faces, ${time+500})`, context)
    assert.ok(draws.includes(captionSources[expected]), `${primaryLabel}: ${patterns.join(' + ')} uses its matching caption`)
    assert.equal(labels.length, 0, 'Loaded image lettering must not be overwritten by a different font')
    scenarios++
  }
}
console.log(`Passed original 19 checks plus ${scenarios} day scenarios with individual finger detection, both hands, reversed detection order, exact final-day text, and invalid extra-hand combinations.`)

// A naturally shorter/splayed ring finger can be straight without its tip
// being 10% farther from the wrist than its PIP joint.
fixture('01110')
context.fixturePoints[13] = { x: 580, y: 450 }
context.fixturePoints[14] = { x: 480, y: 430 }
context.fixturePoints[15] = { x: 440, y: 422 }
context.fixturePoints[16] = { x: 420, y: 418 }
assert.equal(vm.runInContext('raisedFingers(fixturePoints)[3]', context), true, 'Splayed ring finger is raised')
fixture('11111')
context.fixturePoints[1] = { x: 710, y: 530 }
context.fixturePoints[2] = { x: 730, y: 490 }
context.fixturePoints[3] = { x: 752, y: 472 }
context.fixturePoints[4] = { x: 775, y: 455 }
assert.equal(vm.runInContext('raisedFingers(fixturePoints)[0]', context), true, 'Open thumb need not be stretched far sideways')

// Missing/slow background must not suppress any of the new captions.
context.anchor = screen
vm.runInContext('dayHearts.naturalWidth = 0; dayHearts.complete = false; Object.values(dayCaptions).forEach(image => { image.naturalWidth = 0; image.complete = false })', context)
for (const label of ['3일차', '4일차', '5일차', '6일차', '마지막날!!!!!!!!']) {
  labels.length = 0
  labelAlphas.length = 0
  context.testLabel = label
  vm.runInContext('drawPeaceCelebration(anchor, [true,true,true,true,true], testLabel, 0)', context)
  assert.deepEqual(labels, [label], `${label}: visible on first frame without a loaded background`)
  assert.ok(labelAlphas[0] >= .7, 'Initial entrance must not hide the caption')
}
console.log('Passed 7 regressions for relaxed finger positions and captions without a loaded heart background.')
