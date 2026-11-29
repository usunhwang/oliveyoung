import './style.css'
import type { HandLandmarker, FaceLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision'

const canvas = document.querySelector('canvas')!
const ctx = canvas.getContext('2d', { alpha: false })!
const video = document.querySelector('video')!
const panel = document.querySelector('section')!
const button = document.querySelector('button')!
const status = document.querySelector('p')!
const sale = document.querySelector<HTMLImageElement>('#sale')!
const cameraSwitch = document.querySelector<HTMLButtonElement>('#camera-switch')!
const cameraNotice = document.querySelector<HTMLParagraphElement>('#camera-notice')!
const swordToggle = document.querySelector<HTMLButtonElement>('#sword-toggle')!
let swordMode: import('./sword').SwordMode | undefined
type CameraFacing = 'user' | 'environment'
let cameraFacing: CameraFacing = 'user'
async function openCamera(facing: CameraFacing, exact = false) {
  // Mobile devices often require releasing the first camera before opening another.
  ;(video.srcObject as MediaStream | null)?.getTracks().forEach(track => track.stop())
  video.srcObject = null
  const stream = await navigator.mediaDevices.getUserMedia({
    video: {facingMode: exact ? {exact: facing} : {ideal: facing}, width: {ideal: 1280}, height: {ideal: 720}},
    audio: false,
  })
  try {
    const actual = stream.getVideoTracks()[0]?.getSettings().facingMode
    if (exact && actual && actual !== facing) throw new Error('Requested camera unavailable')
    video.srcObject = stream
    await video.play()
    cameraFacing = actual === 'user' || actual === 'environment' ? actual : facing
  } catch (error) {
    stream.getTracks().forEach(track => track.stop())
    video.srcObject = null
    throw error
  }
}
type Point = {x:number, y:number}
const dist = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.y-b.y)
const mid = (a:Point,b:Point):Point => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2})
function pixels(points:NormalizedLandmark[]) {
  return points.map(p => ({x:(cameraFacing === 'user' ? 1-p.x : p.x)*canvas.width,y:p.y*canvas.height}))
}
function straight(a:Point,b:Point,c:Point) {
  return dist(a,c)/(dist(a,b)+dist(b,c))
}
function fingerExtended(p: Point[], i: number) {
  return straight(p[i], p[i+1], p[i+3]) > .91 && dist(p[i+3], p[0]) > dist(p[i+1], p[0]) * 1.1
}
function raisedFingers(p: Point[]) {
  const thumb = straight(p[1], p[2], p[4]) > .83
    && dist(p[4], p[2]) > dist(p[3], p[2]) * 1.4
    && dist(p[4], p[5]) > dist(p[0], p[9]) * .45
    && dist(p[4], p[17]) > dist(p[5], p[17]) * 1.05
  // Judge each finger relative to its own knuckle. Shorter ring/pinky fingers
  // need not extend 10% farther from the wrist than their middle joints.
  const fingers = [5, 9, 13, 17].map(i => straight(p[i], p[i+1], p[i+3]) > .86
    && dist(p[i+3], p[i]) > dist(p[i+1], p[i]) * 1.45
    && dist(p[i+3], p[0]) > dist(p[i+1], p[0]) * .98)
  return [thumb, ...fingers]
}
type DayHand = {hand: Point[], fingers: boolean[], palmFacing: boolean}
function celebrationForHands(hands: DayHand[]) {
  const matches = (hand: DayHand, pattern: string) => hand.fingers.map(up => up ? '1' : '0').join('') === pattern
  // Two-hand combinations take priority over the open hand's standalone day 5.
  for (const primary of hands.filter(hand => hand.palmFacing && matches(hand, '11111'))) {
    const other = hands.find(hand => hand !== primary)
    const label = other && matches(other, '11000') ? '마지막날!!!!!!!!'
      : other && matches(other, '10000') ? '6일차' : '5일차'
    return {hand: primary.hand, fingers: primary.fingers, label}
  }
  for (const [pattern, label] of [['01111', '4일차'], ['01110', '3일차'], ['11110', '3일차']]) {
    const found = hands.find(hand => hand.palmFacing && matches(hand, pattern))
    if (found) return {hand: found.hand, fingers: found.fingers, label}
  }
  const peace = hands.find(({hand, fingers, palmFacing}) => palmFacing
    && fingers[1] && fingers[2] && !fingers[3] && !fingers[4]
    && dist(hand[8], hand[12]) > dist(hand[0], hand[9]) * .28)
  if (peace) return {hand: peace.hand, fingers: peace.fingers, label: '2일차'}
}
function gesture(p:Point[]) {
  const extended = (i:number) => fingerExtended(p, i)
  const palm = dist(p[0], p[9])
  if ([5, 9, 13, 17].every(i => !extended(i) && dist(p[i+3], p[i]) < palm * .85)
      && dist(p[4], p[5]) < palm * .95) return 'fist'
  if (!extended(9) || extended(13) || extended(17)) return
  if (!extended(5)) return 'middle'
  if (dist(p[4],p[9]) < dist(p[5],p[17])*1.25) return 'pair'
  return 'v'
}
function backOfHandFacingCamera(points: NormalizedLandmark[] | undefined, handedness: string | undefined, side: 'back' | 'palm' = 'back') {
  if (!points || (handedness !== 'Left' && handedness !== 'Right')) return false
  // Use the unmirrored 3D palm plane; only the displayed canvas is mirrored.
  const wrist = points[0], index = points[5], pinky = points[17]
  const a = {x: index.x-wrist.x, y: index.y-wrist.y, z: index.z-wrist.z}
  const b = {x: pinky.x-wrist.x, y: pinky.y-wrist.y, z: pinky.z-wrist.z}
  const normal = {x: a.y*b.z-a.z*b.y, y: a.z*b.x-a.x*b.z, z: a.x*b.y-a.y*b.x}
  const length = Math.hypot(normal.x, normal.y, normal.z)
  // Reject edge-on hands as well as palms, for either left or right hand.
  const facing = normal.z * (handedness === 'Right' ? 1 : -1) / length
  return length > 0 && facing * (side === 'back' ? 1 : -1) > .25
}
const message = new Image()
const peaceSale = new Image()
const dayTwo = new Image()
const dayHearts = new Image()
peaceSale.src = import.meta.env.BASE_URL + 'peace-sale.png'
dayTwo.src = import.meta.env.BASE_URL + 'day-two-hearts.png'
dayHearts.src = import.meta.env.BASE_URL + 'day-hearts-background.png'
// Match the lettering baked into day 2 with reference-edited image captions.
const dayCaptions: Record<string, HTMLImageElement> = {'2일차': dayTwo}
for (const [label, filename] of [
  ['3일차', 'day-three-hearts.png'],
  ['4일차', 'day-four-hearts.png'],
  ['5일차', 'day-five-hearts.png'],
  ['6일차', 'day-six-hearts.png'],
  ['마지막날!!!!!!!!', 'day-final-hearts.png'],
]) {
  const image = new Image()
  image.src = import.meta.env.BASE_URL + filename
  dayCaptions[label] = image
}
const captionMasks = new WeakMap<HTMLImageElement, HTMLCanvasElement>()
function captionWithOriginalEdges(image: HTMLImageElement) {
  if (image === dayTwo || !dayHearts.complete || !dayHearts.naturalWidth) return image
  const cached = captionMasks.get(image)
  if (cached) return cached
  // Retain the original heart's transparent silhouette around the edited text.
  const layer = document.createElement('canvas')
  layer.width = image.naturalWidth
  layer.height = image.naturalHeight
  const layerContext = layer.getContext('2d')!
  layerContext.drawImage(image, 0, 0)
  layerContext.globalCompositeOperation = 'destination-in'
  layerContext.drawImage(dayHearts, 0, 0, layer.width, layer.height)
  captionMasks.set(image, layer)
  return layer
}
const cryingCaption = new Image()
cryingCaption.src = import.meta.env.BASE_URL + 'cry-caption.png'

function fistNearEye(hand: Point[], face: Point[]) {
  const eyes = [mid(face[33], face[133]), mid(face[362], face[263])]
  const radius = dist(face[234], face[454]) * .24
  return eyes.some(eye => [5, 6, 9, 10, 13, 14, 17, 18].some(i => dist(hand[i], eye) < radius))
}
message.src = import.meta.env.BASE_URL + 'middle-message.png'

let cryingSince: number | undefined
let peaceSince: number | undefined
function drawPeaceCelebration(hand: Point[], fingers: boolean[], label: string, seconds: number) {
  const entrance = Math.min(1, seconds / .28)
  const ease = 1 - (1 - entrance) ** 3
  const width = Math.min(canvas.width * .22, canvas.height * .3)
  const top = canvas.height * .025 + (1 - ease) * -canvas.height * .045
  const logoHeight = peaceSale.naturalWidth ? width * peaceSale.naturalHeight / peaceSale.naturalWidth : width * .3
  ctx.save()
  ctx.globalAlpha = .7 + ease * .3
  if (peaceSale.naturalWidth) {
    const bob = Math.sin(seconds * 2.5) * canvas.height * .004
    ctx.drawImage(peaceSale, (canvas.width-width)/2, top+bob, width, logoHeight)
  }
  const palmSize = dist(hand[0], hand[9])
  const captionWidth = Math.min(palmSize * 1.65, canvas.width * .34, canvas.height * .44)
  const caption = dayCaptions[label]
  const captionReady = caption?.complete && caption.naturalWidth > 0
  const artwork = captionReady ? caption : dayHearts
  const captionHeight = artwork.naturalWidth ? captionWidth * artwork.naturalHeight / artwork.naturalWidth : captionWidth * 2/3
  const tips = [8, 12, 16, 20].filter((_, index) => fingers[index+1]).map(index => hand[index])
  const centerX = (Math.min(...tips.map(p => p.x)) + Math.max(...tips.map(p => p.x))) / 2
  const bottom = Math.min(...tips.map(p => p.y)) - palmSize * .035
  const centerY = bottom - captionHeight / 2
  // Text stays visible even while the separate heart image is loading.
  const pulse = (1 + Math.sin(seconds * 3.3) * .025) * (.9 + ease * .1)
  ctx.save()
  ctx.translate(centerX, bottom)
  ctx.scale(pulse, pulse)
  if (artwork.complete && artwork.naturalWidth) {
    ctx.drawImage(captionReady ? captionWithOriginalEdges(artwork) : artwork, -captionWidth/2, -captionHeight, captionWidth, captionHeight)
  }
  if (!captionReady) {
    let fontSize = captionWidth * .22
    const font = () => `900 ${fontSize}px Georgia, 'Batang', '바탕', serif`
    ctx.font = font()
    const textWidth = ctx.measureText(label).width
    if (textWidth > captionWidth * .84) {
      fontSize *= captionWidth * .84 / textWidth
      ctx.font = font()
    }
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#c50055'
    ctx.shadowColor = 'rgba(255,235,246,.85)'
    ctx.shadowBlur = captionWidth * .012
    ctx.fillText(label, 0, -captionHeight * .49)
  }
  ctx.restore()
  // Additional hearts rise from the artwork; deterministic phases avoid frame flicker.
  for (let i = 0; i < 18; i++) {
    const phase = (seconds * (.17 + i % 3 * .025) + i * .618) % 1
    const x = centerX + Math.sin(i * 2.4) * captionWidth * .46 + Math.sin(seconds * 1.4 + i) * captionWidth * .025
    const y = centerY + captionHeight * (.48 - phase * 1.05)
    const size = captionWidth * (.012 + i % 4 * .004)
    ctx.save()
    ctx.globalAlpha = ease * Math.sin(phase * Math.PI) * .7
    ctx.translate(x, y)
    ctx.rotate(Math.sin(seconds + i) * .25)
    ctx.fillStyle = ['#f7a6c5', '#dc6b9d', '#fff0f6'][i % 3]!
    ctx.beginPath()
    ctx.moveTo(0, size * .9)
    ctx.bezierCurveTo(-size*1.6, -size*.1, -size*.8, -size*1.3, 0, -size*.55)
    ctx.bezierCurveTo(size*.8, -size*1.3, size*1.6, -size*.1, 0, size*.9)
    ctx.fill()
    ctx.restore()
  }
  for (let i = 0; i < 7; i++) {
    const twinkle = (.5 + .5 * Math.sin(seconds * 4.5 + i * 2.3)) ** 3
    const x = centerX + Math.sin(i * 3.7 + .8) * captionWidth * .48
    const y = centerY + Math.cos(i * 2.1) * captionHeight * .4
    const size = captionWidth * (.018 + twinkle * .019)
    ctx.globalAlpha = ease * twinkle
    ctx.fillStyle = '#fff4fc'
    ctx.beginPath()
    ctx.moveTo(x, y-size)
    ctx.lineTo(x+size*.2, y-size*.2)
    ctx.lineTo(x+size, y)
    ctx.lineTo(x+size*.2, y+size*.2)
    ctx.lineTo(x, y+size)
    ctx.lineTo(x-size*.2, y+size*.2)
    ctx.lineTo(x-size, y)
    ctx.lineTo(x-size*.2, y-size*.2)
    ctx.closePath()
    ctx.fill()
  }
  ctx.restore()
}
function drawTears(face: Point[], seconds: number) {
  const width = dist(face[234], face[454])
  if (width < 1) return
  // Each stream follows the cheek beneath its own lower eyelid.
  for (const [lid, cheek, delay] of [[145, 172, 0], [153, 136, .18], [374, 397, .08], [380, 365, .27]]) {
    const age = seconds - delay
    if (age < 0) continue
    const start = face[lid], end = face[cheek]
    const duration = 1.05 + delay
    const phase = (age % duration) / duration
    const travel = phase ** 1.45
    const at = (t: number) => ({
      x: start.x + (end.x - start.x) * t * .76,
      y: start.y + (end.y - start.y) * t,
    })
    const head = at(travel), tail = at(Math.max(0, travel - .38))
    ctx.save()
    ctx.globalAlpha = Math.min(1, (1-phase)*8)
    ctx.lineCap = 'round'
    const water = ctx.createLinearGradient(tail.x, tail.y, head.x, head.y + .01)
    water.addColorStop(0, 'rgba(194,235,255,0)')
    water.addColorStop(1, 'rgba(178,229,250,.78)')
    ctx.strokeStyle = water
    ctx.lineWidth = width * .018
    ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(head.x, head.y); ctx.stroke()
    const radius = width * (.009 + .008 * Math.min(1, phase * 5))
    ctx.fillStyle = 'rgba(151,214,242,.8)'
    ctx.beginPath(); ctx.ellipse(head.x, head.y, radius, radius*1.4, 0, 0, Math.PI*2); ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,.9)'
    ctx.beginPath(); ctx.arc(head.x-radius*.3, head.y-radius*.4, radius*.35, 0, Math.PI*2); ctx.fill()
    ctx.restore()
  }
}

function drawSpeechBubble(face: Point[]) {
  if (!message.complete || !message.naturalWidth) return
  const left = Math.min(face[234].x, face[454].x)
  const right = Math.max(face[234].x, face[454].x)
  const w = Math.min(canvas.width * .34, Math.max(canvas.width * .14, (right-left) * .85))
  const h = w * .48, gap = w * .12
  const onRight = canvas.width-right >= left
  const x = Math.max(gap, Math.min(canvas.width-w-gap, onRight ? right+gap : left-gap-w))
  const y = Math.max(gap, Math.min(canvas.height-h-gap, face[1].y-h))
  const edge = onRight ? x : x+w, direction = onRight ? -1 : 1
  ctx.save()
  ctx.fillStyle = '#fff'
  ctx.strokeStyle = '#211b21'
  ctx.lineWidth = w * .014
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.roundRect(x,y,w,h,h*.28)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(edge-direction*ctx.lineWidth,y+h*.48)
  ctx.lineTo(edge+direction*gap,y+h*.84)
  ctx.lineTo(edge-direction*ctx.lineWidth,y+h*.73)
  ctx.fill()
  ctx.stroke()
  ctx.drawImage(message,x+w*.04,y+h*.12,w*.92,h*.76)
  ctx.restore()
}
const lowerLids = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133],
  [263, 249, 390, 373, 374, 380, 381, 382, 362],
]

function shadow(face: Point[], indices: number[]) {
  const lid = indices.map(index => face[index])
  const outer = lid[0], inner = lid[lid.length - 1]
  const width = dist(outer, inner)
  if (width < 2) return
  const ux = (inner.x - outer.x) / width, uy = (inner.y - outer.y) / width
  const chin = face[152]
  const sign = (chin.y - outer.y) * ux - (chin.x - outer.x) * uy >= 0 ? 1 : -1
  const vx = -uy * sign, vy = ux * sign
  const edge = lid.map(p => ({
    x: ((p.x - outer.x) * ux + (p.y - outer.y) * uy) / width,
    y: ((p.x - outer.x) * vx + (p.y - outer.y) * vy) / width,
  }))

  ctx.save()
  ctx.transform(width * ux, width * uy, width * vx, width * vy, outer.x, outer.y)
  // Clip the pigment at the tracked lash line, including when the eye blinks.
  ctx.beginPath()
  ctx.moveTo(-.16, -.1)
  ctx.lineTo(0, 0)
  for (let i = 1; i < edge.length - 1; i++) {
    const next = mid(edge[i], edge[i + 1])
    ctx.quadraticCurveTo(edge[i].x, edge[i].y, next.x, next.y)
  }
  ctx.lineTo(1, 0)
  ctx.lineTo(1.13, -.07)
  ctx.lineTo(1.13, 1)
  ctx.lineTo(-.16, 1)
  ctx.closePath()
  ctx.clip()
  ctx.translate(.49, edge[4].y - .07)
  ctx.scale(.64, .79)
  const pigment = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  pigment.addColorStop(0, 'rgba(24, 12, 24, .91)')
  pigment.addColorStop(.42, 'rgba(37, 17, 34, .87)')
  pigment.addColorStop(.67, 'rgba(62, 29, 48, .71)')
  pigment.addColorStop(.84, 'rgba(96, 49, 59, .36)')
  pigment.addColorStop(1, 'rgba(108, 61, 63, 0)')
  ctx.fillStyle = pigment
  ctx.fillRect(-1, -1, 2, 2)
  ctx.restore()
}
type Particle = Point & {vx:number,vy:number,life:number,max:number,color:string,smoke:boolean}
let particles:Particle[]=[], last=0, burst=0, puff=0
function render(hands:HandLandmarker,faces:FaceLandmarker,time:number) {
  const dt=Math.min(.07,(time-last)/1000); last=time
  ctx.save()
  if (cameraFacing === 'user') { ctx.translate(canvas.width,0); ctx.scale(-1,1) }
  ctx.drawImage(video,0,0,canvas.width,canvas.height); ctx.restore()
  if (swordMode?.active) {
    swordMode.processVideo(time, cameraFacing === 'user', ctx)
    return
  }
  const detection = hands.detectForVideo(video,time)
  const tracked = detection.landmarks.map((points, index) => {
    const hand = pixels(points)
    const pose = gesture(hand)
    const backFacing = backOfHandFacingCamera(detection.worldLandmarks[index], detection.handedness[index]?.[0]?.categoryName)
    const palmFacing = backOfHandFacingCamera(detection.worldLandmarks[index], detection.handedness[index]?.[0]?.categoryName, 'palm')
    const fingers = raisedFingers(hand)
    if (pose === 'pair' || pose === 'v') {
      return {hand, fingers, palmFacing, pose: pose === 'pair' && backFacing ? 'pair' : undefined}
    }
    return {hand, fingers, palmFacing, pose}
  })
  const h = tracked.find(result => result.pose === 'pair')?.hand
  // Only these hand poses use face landmarks. Always use the current video frame.
  const facePoints = tracked.some(result => result.pose)
    ? faces.detectForVideo(video,time).faceLandmarks[0]
    : undefined
  const f = facePoints && pixels(facePoints)

  if(h) {
    const unit=canvas.width/640
    const size=Math.min(canvas.width*.32,canvas.height*.28)
    if(sale.complete && sale.naturalWidth){
      const scale=size/Math.max(sale.naturalWidth,sale.naturalHeight)
      const width=sale.naturalWidth*scale
      ctx.drawImage(sale,(canvas.width-width)/2,canvas.height*.025,width,sale.naturalHeight*scale)
    }
    const grip=mid(mid(h[8],h[7]),mid(h[12],h[11]))
    const span=dist(h[0],h[9]), mouth=f && mid(f[13],f[14])
    const ang=Math.atan2(h[8].y-h[12].y,h[8].x-h[12].x)
    ctx.save()
    ctx.translate(grip.x,grip.y)
    ctx.rotate(ang)
    ctx.scale(span/100,span/100)
    function tube(x:number,width:number,colors:string[]){
      const gradient=ctx.createLinearGradient(0,-4.5,0,4.5)
      colors.forEach((color,i)=>gradient.addColorStop(i/(colors.length-1),color))
      ctx.fillStyle=gradient
      ctx.fillRect(x,-4.5,width,9)
    }
    tube(-22,25,['#815036','#edc494','#ca935c','#74452e'])
    ctx.fillStyle='rgba(91,48,24,.42)'
    for(let i=0;i<48;i++) ctx.fillRect(-21+(i*17%23),-4+(i*11%19)*.41,.8,.55)
    tube(3,77,['#a4a093','#fffdf5','#f0ecdf','#9e988c'])
    tube(3,1.4,['#907e54','#ecdbb3','#a38a5d'])
    tube(79,4,['#655247','#9c8476','#4e4038'])
    tube(83,3,['#5e352e','#ffba59','#f46b2e','#61372d'])
    ctx.fillStyle='#786f6b'
    ctx.beginPath(); ctx.ellipse(86,0,1.8,4.4,0,0,Math.PI*2); ctx.fill()
    ctx.fillStyle='#c4beb6'
    for(let i=0;i<18;i++) ctx.fillRect(79+(i*3%8),-3+(i*5%13)*.48,1,.7)
    ctx.restore()
    if(mouth && Math.min(dist(grip,mouth),dist(h[8],mouth),dist(h[12],mouth))<dist(f[234],f[454])*.36) {
      for (const lid of lowerLids) shadow(f, lid)
      if(time>puff) {
        puff=time+65
        particles.push({x:grip.x+Math.cos(ang)*span*.86,y:grip.y+Math.sin(ang)*span*.86,vx:(Math.random()-.5)*20*unit,vy:-45*unit,life:1.2,max:1.2,color:'white',smoke:true})
      }
      if(time>burst) {
        burst=time+370
        for(const side of [-1,1]){
          const x=canvas.width/2+side*size*.5
          const y=canvas.height*.025+size*(.35+Math.random()*.42)
          const color=['#00f5ff','#ff42d0','#caff30','#ae67ff'][Math.floor(Math.random()*4)]
          for(let i=0;i<32;i++){
            const angle=(i+Math.random()*.5)*Math.PI/16
            const speed=(.45+Math.random()*.7)*size
            particles.push({x,y,vx:side*speed*(.44+Math.cos(angle)),vy:speed*Math.sin(angle)*.8,life:.94,max:.94,color,smoke:false})
          }
        }
      }
    }
  } else particles.length=0
  let live = 0
  for(const p of particles){
    p.life-=dt; p.x+=p.vx*dt; p.y+=p.vy*dt
    if (p.life <= 0) continue
    particles[live++] = p
    p.vy+=p.smoke?0:40*dt; ctx.globalAlpha=Math.max(0,p.life/p.max)*(p.smoke?.24:1)
    if(!p.smoke){
      const unit=canvas.width/640
      ctx.save()
      ctx.globalCompositeOperation='lighter'
      ctx.lineCap='round'
      ctx.beginPath(); ctx.moveTo(p.x-p.vx*.075,p.y-p.vy*.075); ctx.lineTo(p.x,p.y)
      ctx.strokeStyle=p.color
      ctx.globalAlpha*=.23; ctx.lineWidth=7*unit; ctx.stroke()
      ctx.globalAlpha*=3; ctx.lineWidth=2.7*unit; ctx.stroke()
      ctx.strokeStyle='#fff'; ctx.lineWidth=.85*unit; ctx.stroke()
      ctx.restore()
      continue
    }
    ctx.fillStyle=p.color; ctx.beginPath(); ctx.arc(p.x,p.y,(p.smoke?4+12*(1-p.life/p.max):2)*canvas.width/640,0,Math.PI*2); ctx.fill()
  }
  particles.length=live; ctx.globalAlpha=1
  if (f && tracked.some(result => result.pose === 'middle')) drawSpeechBubble(f)
  const crying = f && tracked.some(({pose, hand}) => pose === 'fist' && fistNearEye(hand, f))
  if (crying) {
    cryingSince ??= time
    drawTears(f, (time - cryingSince) / 1000)
  } else {
    cryingSince = undefined
  }
  if (crying && cryingCaption.naturalWidth) {
    const width = Math.min(canvas.width * .92, canvas.height * 1.12)
    const height = width * cryingCaption.naturalHeight / cryingCaption.naturalWidth
    ctx.drawImage(cryingCaption, (canvas.width-width)/2, canvas.height*.035, width, height)
  }
  const celebration = celebrationForHands(tracked)
  if (celebration) {
    peaceSince ??= time
    drawPeaceCelebration(celebration.hand, celebration.fingers, celebration.label, (time - peaceSince) / 1000)
  } else {
    peaceSince = undefined
  }
}
button.onclick=async()=>{
  button.disabled=true; status.textContent='카메라와 필터를 준비하고 있어요.'
  let hand:HandLandmarker|undefined, face:FaceLandmarker|undefined
  try {
    await openCamera(cameraFacing)
    const { FilesetResolver, HandLandmarker, FaceLandmarker } = await import('@mediapipe/tasks-vision')
    const base=import.meta.env.BASE_URL
    const wasm=await FilesetResolver.forVisionTasks(base+'wasm')
    hand=await HandLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:base+'models/hand.task'},runningMode:'VIDEO',numHands:2})
    face=await FaceLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:base+'models/face.task'},runningMode:'VIDEO'})
    canvas.width=video.videoWidth; canvas.height=video.videoHeight
    function resizeFrame(){
      if (!video.videoWidth || !video.videoHeight) return
      const ratio=video.videoWidth/video.videoHeight
      canvas.style.setProperty('--frame-width',100*ratio+'dvh')
      const width=Math.round(Math.min(innerWidth,innerHeight*ratio)*Math.min(devicePixelRatio,2))
      canvas.width=Math.max(video.videoWidth,width)
      canvas.height=Math.round(canvas.width/ratio)
      ctx.imageSmoothingQuality='high'
      particles=[]
      swordMode?.resize()
    }
    resizeFrame()
    window.addEventListener('resize',resizeFrame)
    panel.hidden=true
    cameraSwitch.hidden=false
    swordToggle.hidden=false
    cameraSwitch.setAttribute('aria-label', cameraFacing === 'user' ? '후면 카메라로 전환' : '전면 카메라로 전환')
    const videoCallbacks = typeof video.requestVideoFrameCallback === 'function'
    let pending: number | undefined
    let previous = -1
    let changingCamera = false
    let active = true
    function updateSwordButton(enabled: boolean) {
      swordToggle.setAttribute('aria-pressed', String(enabled))
      swordToggle.setAttribute('aria-label', enabled ? '검 모드 끄기' : '검 모드 켜기')
      canvas.style.touchAction = enabled ? 'none' : ''
    }
    swordToggle.onclick = async () => {
      if (changingCamera || swordToggle.disabled || !active) return
      swordToggle.disabled = cameraSwitch.disabled = true
      swordToggle.setAttribute('aria-busy', 'true')
      cameraNotice.hidden = true
      try {
        if (!swordMode) {
          cameraNotice.textContent = '검과 사람 인식을 준비하고 있어요.'
          cameraNotice.hidden = false
          const { SwordMode } = await import('./sword')
          swordMode = await SwordMode.create(video, canvas, () => {
            swordMode?.dispose()
            swordMode = undefined
            updateSwordButton(false)
            cameraNotice.textContent = '검 모드를 실행할 수 없어요. 다시 눌러 주세요.'
            cameraNotice.hidden = false
          })
        }
        swordMode.setActive(!swordMode.active)
        updateSwordButton(swordMode.active)
        cameraNotice.hidden = true
        particles = []
        peaceSince = cryingSince = undefined
      } catch {
        swordMode?.setActive(false)
        updateSwordButton(false)
        cameraNotice.textContent = '검 모드를 준비하지 못했어요. 다시 눌러 주세요.'
        cameraNotice.hidden = false
      } finally {
        swordToggle.disabled = cameraSwitch.disabled = false
        swordToggle.removeAttribute('aria-busy')
      }
    }
    function schedule() {
      if (!active || changingCamera || document.hidden || pending !== undefined) return
      pending = videoCallbacks ? video.requestVideoFrameCallback(frame) : requestAnimationFrame(frame)
    }
    function frame(time: number) {
      pending = undefined
      if (!active || changingCamera || document.hidden) return
      if (video.readyState >= 2 && (videoCallbacks || previous !== video.currentTime)) {
        previous = video.currentTime
        render(hand!, face!, time)
      }
      schedule()
    }
    function syncVisibility() {
      const stream = video.srcObject as MediaStream | null
      for (const track of stream?.getVideoTracks() ?? []) track.enabled = !document.hidden
      if (document.hidden) cancelPending()
      schedule()
    }
    function cancelPending() {
      if (pending !== undefined) {
        if (videoCallbacks) video.cancelVideoFrameCallback(pending)
        else cancelAnimationFrame(pending)
        pending = undefined
      }
    }
    cameraSwitch.onclick = async () => {
      if (changingCamera || !active) return
      changingCamera = true
      cameraSwitch.disabled = true
      swordToggle.disabled = true
      swordMode?.reset()
      cameraSwitch.setAttribute('aria-busy', 'true')
      cameraNotice.hidden = true
      cancelPending()
      const previousFacing = cameraFacing
      try {
        await openCamera(previousFacing === 'user' ? 'environment' : 'user', true)
      } catch {
        try {
          await openCamera(previousFacing)
          cameraNotice.textContent = '다른 카메라를 열 수 없어 기존 카메라로 돌아왔어요.'
          cameraNotice.hidden = false
        } catch {
          active = false
          window.removeEventListener('resize', resizeFrame)
          document.removeEventListener('visibilitychange', syncVisibility)
          hand?.close(); face?.close()
          cameraSwitch.hidden = true
          swordToggle.hidden = true
          swordMode?.setActive(false)
          updateSwordButton(false)
          panel.hidden = false
          status.textContent = '카메라를 다시 열 수 없어요. 카메라 켜기를 눌러 다시 시도해 주세요.'
          button.disabled = false
        }
      } finally {
        changingCamera = false
        cameraSwitch.disabled = false
        swordToggle.disabled = false
        cameraSwitch.removeAttribute('aria-busy')
        cameraSwitch.setAttribute('aria-label', cameraFacing === 'user' ? '후면 카메라로 전환' : '전면 카메라로 전환')
        previous = -1
        particles = []
        peaceSince = cryingSince = undefined
        if (active) { resizeFrame(); syncVisibility() }
      }
    }
    document.addEventListener('visibilitychange', syncVisibility)
    syncVisibility()
  } catch {
    hand?.close(); face?.close()
    ;(video.srcObject as MediaStream|null)?.getTracks().forEach(track=>track.stop())
    status.textContent='카메라나 필터를 열 수 없어요. 카메라 연결과 브라우저 권한을 확인해 주세요.'
    button.disabled=false
  }
}




