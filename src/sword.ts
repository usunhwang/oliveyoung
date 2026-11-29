import * as THREE from 'three'
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision'
import { maskContainsPoint, SwordCombat, swingPose } from './sword-combat'

export class SwordMode {
  active = false
  readonly combat = new SwordCombat()
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(65, 1, .01, 20)
  private held = new THREE.Group()
  private maskCanvas = document.createElement('canvas')
  private maskContext = this.maskCanvas.getContext('2d')!
  private maskData = new Uint8Array()
  private maskPixels: ImageData | undefined
  private maskTime = -Infinity
  private frame: number | undefined
  private mirrored = true
  private onTarget = false
  private pixelRatio = 1
  private width = 0
  private height = 0
  private overlay = document.querySelector<HTMLDivElement>('#sword-overlay')!
  private video: HTMLVideoElement
  private cameraCanvas: HTMLCanvasElement
  private segmenter: ImageSegmenter
  private onError: () => void

  static async create(video: HTMLVideoElement, cameraCanvas: HTMLCanvasElement, onError: () => void) {
    const image = new Image()
    image.src = import.meta.env.BASE_URL + 'diamond-sword.png'
    await image.decode()
    const files = await FilesetResolver.forVisionTasks(import.meta.env.BASE_URL + 'wasm')
    const segmenter = await ImageSegmenter.createFromOptions(files, {
      baseOptions: {modelAssetPath: import.meta.env.BASE_URL + 'models/person-segmenter.tflite'},
      runningMode: 'VIDEO', outputCategoryMask: false, outputConfidenceMasks: true,
    })
    try { return new SwordMode(video, cameraCanvas, segmenter, image, onError) }
    catch (error) { segmenter.close(); throw error }
  }

  private constructor(
    video: HTMLVideoElement,
    cameraCanvas: HTMLCanvasElement,
    segmenter: ImageSegmenter,
    image: HTMLImageElement,
    onError: () => void,
  ) {
    this.video = video
    this.cameraCanvas = cameraCanvas
    this.segmenter = segmenter
    this.onError = onError
    this.renderer = new THREE.WebGLRenderer({alpha: true, antialias: false, powerPreference: 'low-power'})
    this.renderer.setClearColor(0, 0)
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.domElement.className = 'sword-canvas'
    this.renderer.domElement.addEventListener('webglcontextlost', event => {
      event.preventDefault()
      this.setActive(false)
      this.onError()
    })
    this.overlay.prepend(this.renderer.domElement)
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.4))
    const light = new THREE.DirectionalLight(0xffffff, 2)
    light.position.set(-3, 5, 5)
    this.scene.add(light)
    this.buildSword(image)
    this.scene.add(this.held)
    document.addEventListener('pointerdown', this.pointerDown)
    document.addEventListener('visibilitychange', this.visibilityChanged)
    window.addEventListener('resize', this.resize)
  }

  private buildSword(image: HTMLImageElement) {
    const texture = document.createElement('canvas')
    texture.width = image.naturalWidth
    texture.height = image.naturalHeight
    const textureContext = texture.getContext('2d')!
    textureContext.drawImage(image, 0, 0)
    const pixels = textureContext.getImageData(0, 0, texture.width, texture.height).data
    const opaque = []
    for (let y = 0; y < texture.height; y++) for (let x = 0; x < texture.width; x++) {
      const i = (y * texture.width + x) * 4
      if (pixels[i+3] > 127) opaque.push({x, y, color: (pixels[i] << 16) | (pixels[i+1] << 8) | pixels[i+2]})
    }
    // Extrude every opaque texel: this is solid, lit voxel geometry, not a billboard.
    const unit = .078
    const sword = new THREE.InstancedMesh(
      new THREE.BoxGeometry(unit, unit, unit * .85),
      new THREE.MeshLambertMaterial({color: 0xffffff}), opaque.length,
    )
    const transform = new THREE.Matrix4()
    const color = new THREE.Color()
    opaque.forEach((pixel, i) => {
      transform.makeTranslation((pixel.x - 2.5) * unit, (13 - pixel.y) * unit, 0)
      sword.setMatrixAt(i, transform)
      sword.setColorAt(i, color.setHex(pixel.color))
    })
    sword.instanceMatrix.needsUpdate = true
    if (sword.instanceColor) sword.instanceColor.needsUpdate = true
    const grip = new THREE.Group()
    // The source sprite runs bottom-left to top-right; rotate it upright first.
    grip.rotation.z = Math.PI / 4
    grip.position.set(0, .12, -.03)
    grip.add(sword)
    this.held.add(grip)
    const hand = new THREE.Mesh(new THREE.BoxGeometry(.26, .29, .29), new THREE.MeshLambertMaterial({color: 0xc18b60}))
    hand.position.set(.01, -.015, .09)
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(.28, .72, .3), new THREE.MeshLambertMaterial({color: 0x57535c}))
    sleeve.position.set(.055, -.5, .1)
    sleeve.rotation.z = -.12
    this.held.add(hand, sleeve)
  }

  setActive(active: boolean) {
    this.active = active
    this.reset()
    this.overlay.hidden = !active
    if (active) { this.resize(); this.animate() }
    else if (this.frame !== undefined) { cancelAnimationFrame(this.frame); this.frame = undefined }
  }

  reset() {
    this.combat.reset()
    this.maskTime = -Infinity
    this.maskData = new Uint8Array()
    this.onTarget = false
  }

  dispose() {
    this.setActive(false)
    document.removeEventListener('pointerdown', this.pointerDown)
    document.removeEventListener('visibilitychange', this.visibilityChanged)
    window.removeEventListener('resize', this.resize)
    this.segmenter.close()
    this.scene.traverse(object => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose()
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose()
      }
    })
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  readonly resize = () => {
    const rect = this.cameraCanvas.getBoundingClientRect()
    this.overlay.style.left = rect.left + 'px'
    this.overlay.style.top = rect.top + 'px'
    this.overlay.style.width = rect.width + 'px'
    this.overlay.style.height = rect.height + 'px'
    const ratio = Math.min(devicePixelRatio, 2)
    if (rect.width === this.width && rect.height === this.height && ratio === this.pixelRatio) return
    this.width = rect.width
    this.height = rect.height
    this.pixelRatio = ratio
    this.renderer.setPixelRatio(ratio)
    this.renderer.setSize(Math.max(1, rect.width), Math.max(1, rect.height), false)
    this.camera.aspect = rect.width / Math.max(1, rect.height)
    this.camera.updateProjectionMatrix()
  }

  private readonly pointerDown = (event: PointerEvent) => {
    if (!this.active || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return
    if (event.target instanceof Element && event.target.closest('button, section')) return
    const rect = this.cameraCanvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    event.preventDefault()
    const x = (event.clientX - rect.left) / rect.width * 2 - 1
    const y = 1 - (event.clientY - rect.top) / rect.height * 2
    this.combat.attack(performance.now(), x, y)
  }

  private readonly visibilityChanged = () => {
    if (document.hidden) {
      this.reset()
      if (this.frame !== undefined) { cancelAnimationFrame(this.frame); this.frame = undefined }
    } else if (this.active) this.animate()
  }

  private readonly animate = () => {
    this.frame = undefined
    if (!this.active || document.hidden) return
    const now = performance.now()
    // A stale mask (paused camera, switch, dropped frames) can never score a hit.
    const validTarget = this.onTarget && now - this.maskTime < 180
    this.combat.update(now, validTarget)
    const pose = swingPose(this.combat.progress(now))
    const halfH = Math.tan(65 * Math.PI / 360) * 2.2
    const halfW = halfH * this.camera.aspect
    const idle = Math.sin(now * .0017) * .012
    this.held.position.set(halfW * .54 + pose.x + this.combat.aim.x * halfW * .45 * pose.arc,
      -halfH * .64 + pose.y + this.combat.aim.y * halfH * .35 * pose.arc + idle, -2.2 + pose.z)
    this.held.rotation.set(-.12 + pose.pitch - this.combat.aim.y * .35 * pose.arc,
      -.48 + pose.yaw + this.combat.aim.x * .45 * pose.arc, .42 + pose.roll)
    this.renderer.render(this.scene, this.camera)
    this.frame = requestAnimationFrame(this.animate)
  }

  processVideo(time: number, mirrored: boolean, context: CanvasRenderingContext2D) {
    if (!this.active) return
    this.mirrored = mirrored
    // Run human segmentation at most 15 fps; render the sword independently at display rate.
    if (time - this.maskTime >= 66) {
      try {
        this.segmenter.segmentForVideo(this.video, time, result => {
          // The bundled selfie model exposes one foreground-probability channel
          // (label "selfie"), rather than a two-class category-index mask.
          const masks = result.confidenceMasks
          const mask = masks?.[masks.length === 1 ? 0 : 1]
          if (!mask) { this.onTarget = false; return }
          const confidence = mask.getAsFloat32Array()
          const bytes = new Uint8Array(confidence.length)
          for (let i = 0; i < bytes.length; i++) bytes[i] = confidence[i] >= .65 ? 1 : 0
          if (!this.maskPixels || this.maskCanvas.width !== mask.width || this.maskCanvas.height !== mask.height) {
            this.maskCanvas.width = mask.width
            this.maskCanvas.height = mask.height
            this.maskPixels = this.maskContext.createImageData(mask.width, mask.height)
          }
          this.maskData = bytes
          const rgba = this.maskPixels!.data
          for (let i = 0; i < bytes.length; i++) {
            rgba[i*4] = 255; rgba[i*4+1] = 20; rgba[i*4+2] = 25
            rgba[i*4+3] = bytes[i] === 1 ? 255 : 0
          }
          this.maskContext.putImageData(this.maskPixels!, 0, 0)
          this.onTarget = maskContainsPoint(this.maskData, mask.width, mask.height)
          this.maskTime = time
        })
      } catch {
        this.setActive(false)
        this.onError()
        return
      }
    }
    this.combat.update(time, this.onTarget && time - this.maskTime < 180)
    const opacity = this.combat.hurtOpacity(time)
    if (opacity && this.maskData.length) {
      context.save()
      context.globalAlpha = opacity
      if (this.mirrored) { context.translate(this.cameraCanvas.width, 0); context.scale(-1, 1) }
      context.drawImage(this.maskCanvas, 0, 0, this.cameraCanvas.width, this.cameraCanvas.height)
      context.restore()
    }
  }
}
