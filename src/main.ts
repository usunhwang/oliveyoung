import './style.css'
import type { HandLandmarker, FaceLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision'

const canvas = document.querySelector('canvas')!
const ctx = canvas.getContext('2d', { alpha: false })!
const video = document.querySelector('video')!
const panel = document.querySelector('section')!
const button = document.querySelector('button')!
const status = document.querySelector('p')!
const sale = document.querySelector<HTMLImageElement>('#sale')!
type Point = {x:number, y:number}
const dist = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.y-b.y)
const mid = (a:Point,b:Point):Point => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2})
function pixels(points:NormalizedLandmark[]) {
  return points.map(p => ({x:(1-p.x)*canvas.width,y:p.y*canvas.height}))
}
function straight(a:Point,b:Point,c:Point) {
  return dist(a,c)/(dist(a,b)+dist(b,c))
}
function gesture(p:Point[]) {
  const extended = (i:number) => straight(p[i],p[i+1],p[i+3])>.91 && dist(p[i+3],p[0])>dist(p[i+1],p[0])*1.1
  const palm = dist(p[0], p[9])
  if ([5, 9, 13, 17].every(i => !extended(i) && dist(p[i+3], p[i]) < palm * .85)
      && dist(p[4], p[5]) < palm * .95) return 'fist'
  if (!extended(9) || extended(13) || extended(17)) return
  if (!extended(5)) return 'middle'
  if (dist(p[4],p[9]) < dist(p[5],p[17])*1.25) return 'pair'
}
const message = new Image()
const cryingCaption = new Image()
cryingCaption.src = import.meta.env.BASE_URL + 'cry-caption.png'

function fistNearEye(hand: Point[], face: Point[]) {
  const eyes = [mid(face[33], face[133]), mid(face[362], face[263])]
  const radius = dist(face[234], face[454]) * .24
  return eyes.some(eye => [5, 6, 9, 10, 13, 14, 17, 18].some(i => dist(hand[i], eye) < radius))
}
message.src = import.meta.env.BASE_URL + 'middle-message.png'

let cryingSince: number | undefined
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
  ctx.save(); ctx.translate(canvas.width,0); ctx.scale(-1,1)
  ctx.drawImage(video,0,0,canvas.width,canvas.height); ctx.restore()
  const tracked = hands.detectForVideo(video,time).landmarks.map(points => {
    const hand = pixels(points)
    return {hand, pose: gesture(hand)}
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
}
button.onclick=async()=>{
  button.disabled=true; status.textContent='카메라와 필터를 준비하고 있어요.'
  let hand:HandLandmarker|undefined, face:FaceLandmarker|undefined
  try {
    video.srcObject=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280},height:{ideal:720}},audio:false})
    await video.play()
    const { FilesetResolver, HandLandmarker, FaceLandmarker } = await import('@mediapipe/tasks-vision')
    const base=import.meta.env.BASE_URL
    const wasm=await FilesetResolver.forVisionTasks(base+'wasm')
    hand=await HandLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:base+'models/hand.task'},runningMode:'VIDEO',numHands:2})
    face=await FaceLandmarker.createFromOptions(wasm,{baseOptions:{modelAssetPath:base+'models/face.task'},runningMode:'VIDEO'})
    canvas.width=video.videoWidth; canvas.height=video.videoHeight
    canvas.style.setProperty('--frame-width',100*canvas.width/canvas.height+'dvh')
    function resizeFrame(){
      const ratio=video.videoWidth/video.videoHeight
      const width=Math.round(Math.min(innerWidth,innerHeight*ratio)*Math.min(devicePixelRatio,2))
      canvas.width=Math.max(video.videoWidth,width)
      canvas.height=Math.round(canvas.width/ratio)
      ctx.imageSmoothingQuality='high'
      particles=[]
    }
    resizeFrame()
    window.addEventListener('resize',resizeFrame)
    panel.hidden=true
    const videoCallbacks = typeof video.requestVideoFrameCallback === 'function'
    let pending: number | undefined
    let previous = -1
    function schedule() {
      if (document.hidden || pending !== undefined) return
      pending = videoCallbacks ? video.requestVideoFrameCallback(frame) : requestAnimationFrame(frame)
    }
    function frame(time: number) {
      pending = undefined
      if (document.hidden) return
      if (video.readyState >= 2 && (videoCallbacks || previous !== video.currentTime)) {
        previous = video.currentTime
        render(hand!, face!, time)
      }
      schedule()
    }
    function syncVisibility() {
      const stream = video.srcObject as MediaStream
      for (const track of stream.getVideoTracks()) track.enabled = !document.hidden
      if (document.hidden && pending !== undefined) {
        if (videoCallbacks) video.cancelVideoFrameCallback(pending)
        else cancelAnimationFrame(pending)
        pending = undefined
      }
      schedule()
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




