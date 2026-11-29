export const SWING_DURATION = 320
export const CONTACT_PROGRESS = .34
export const HURT_DURATION = 360

export function swingPose(progress: number) {
  const t = Math.max(0, Math.min(1, progress))
  const arc = Math.sin(Math.sqrt(t) * Math.PI)
  return {
    x: -.4 * arc,
    y: .2 * Math.sin(Math.sqrt(t) * Math.PI * 2),
    z: -.2 * Math.sin(t * Math.PI),
    pitch: -80 * arc * Math.PI / 180,
    yaw: -20 * Math.sin(t * t * Math.PI) * Math.PI / 180,
    roll: -20 * arc * Math.PI / 180,
    arc,
  }
}

export function maskContainsPoint(data: Uint8Array, width: number, height: number, x = .5, y = .5, mirrored = false) {
  if (!width || !height || data.length !== width * height || x < 0 || x > 1 || y < 0 || y > 1) return false
  const px = Math.min(width - 1, Math.floor((mirrored ? 1 - x : x) * width))
  const py = Math.min(height - 1, Math.floor(y * height))
  return data[py * width + px] === 1
}

export class SwordCombat {
  swingAt = -Infinity
  hurtAt = -Infinity
  private contactDone = true
  private queuedAim: {x: number, y: number} | undefined
  aim = {x: 0, y: 0}

  attack(time: number, x: number, y: number) {
    const aim = {x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y))}
    if (time - this.swingAt < SWING_DURATION) {
      this.queuedAim = aim
      return
    }
    this.start(time, aim)
  }

  private start(time: number, aim: {x: number, y: number}) {
    this.swingAt = time
    this.aim = aim
    this.contactDone = false
  }

  update(time: number, onTarget: boolean) {
    let hit = false
    if (!this.contactDone && time - this.swingAt >= SWING_DURATION * CONTACT_PROGRESS) {
      this.contactDone = true
      if (onTarget) { this.hurtAt = time; hit = true }
    }
    if (time - this.swingAt >= SWING_DURATION && this.queuedAim) {
      const aim = this.queuedAim
      this.queuedAim = undefined
      this.start(time, aim)
    }
    return hit
  }

  progress(time: number) { return Math.min(1, Math.max(0, (time - this.swingAt) / SWING_DURATION)) }
  hurtOpacity(time: number) {
    const age = time - this.hurtAt
    return age >= 0 && age < HURT_DURATION ? .56 * (1 - age / HURT_DURATION) ** .55 : 0
  }
  reset() {
    this.swingAt = this.hurtAt = -Infinity
    this.contactDone = true
    this.queuedAim = undefined
  }
}
