import { MAX_UNITS } from '../../sim/units.ts'
import type { BakedClip } from './bake.ts'

/** Segundos que tarda en pasar de una animación a otra. */
const FADE = 0.18
/** Casillas por segundo por debajo de las que se da por parada. */
const STILL = 0.12

export interface Pose {
  /** Fila de la textura para la animación de ahora y la anterior. */
  row: number
  before: number
  /** Cuánto pesa todavía la anterior. */
  mix: number
}

/** Elige la animación de cada unidad por su velocidad y la hace avanzar según lo que anda. */
export class UnitAnimator {
  private readonly speed = new Float32Array(MAX_UNITS)
  private readonly clip = new Uint8Array(MAX_UNITS)
  private readonly phase = new Float32Array(MAX_UNITS)
  private readonly oldClip = new Uint8Array(MAX_UNITS)
  private readonly oldPhase = new Float32Array(MAX_UNITS)
  private readonly fade = new Float32Array(MAX_UNITS)

  /** Empieza de cero: parada y en un momento cualquiera, para que no se muevan todas a la vez. */
  reset(id: number): void {
    this.speed[id] = this.clip[id] = this.fade[id] = this.oldClip[id] = this.oldPhase[id] = 0
    this.phase[id] = (id * 0.618034) % 1
  }

  /**
   * `clips` va de la más lenta a la más rápida y la primera es estar parada.
   * `speed` son las casillas por segundo que lleva de verdad.
   */
  update(id: number, clips: readonly BakedClip[], speed: number, dt: number, out: Pose): void {
    this.speed[id]! += (speed - this.speed[id]!) * (1 - Math.exp(-9 * dt))
    const pace = this.speed[id]!
    const best = this.choose(clips, pace, this.clip[id]!)
    if (best !== this.clip[id]) {
      this.oldClip[id] = this.clip[id]!
      this.oldPhase[id] = this.phase[id]!
      this.fade[id] = 1
      // Entre dos formas de andar se sigue con el mismo pie.
      if (this.clip[id] === 0) this.phase[id] = (id * 0.618034) % 1
      this.clip[id] = best
    }
    const now = clips[this.clip[id]!]!
    const old = clips[this.oldClip[id]!]!
    this.phase[id] = advance(now, this.phase[id]!, pace, dt)
    if (this.fade[id]! > 0) {
      this.fade[id] = Math.max(0, this.fade[id]! - dt / FADE)
      this.oldPhase[id] = advance(old, this.oldPhase[id]!, pace, dt)
    }
    out.row = now.row + this.phase[id]! * now.frames
    out.before = old.row + this.oldPhase[id]! * old.frames
    const t = this.fade[id]!
    out.mix = t * t * (3 - 2 * t)
  }

  /** La que menos hay que acelerar o frenar para que los pies no patinen. Cambia solo si mejora con claridad. */
  private choose(clips: readonly BakedClip[], pace: number, current: number): number {
    if (pace < (current === 0 ? STILL * 1.6 : STILL)) return 0
    const strain = (k: number) => {
      const natural = clips[k]!.stride / clips[k]!.seconds
      return Math.max(pace / natural, natural / pace)
    }
    let best = current === 0 ? 1 : current
    for (let k = 1; k < clips.length; k++) if (strain(k) < strain(best) * 0.85) best = k
    return best
  }
}

function advance(clip: BakedClip, phase: number, pace: number, dt: number): number {
  const next = phase + (clip.stride > 0 ? (pace * dt) / clip.stride : dt / clip.seconds)
  return next - Math.floor(next)
}
