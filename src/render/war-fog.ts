import { ClampToEdgeWrapping, DataTexture, LinearFilter, RGFormat, UnsignedByteType, type Color, type Node } from 'three/webgpu'
import { cameraPosition, dot, Fn, mix, output, positionWorld, smoothstep, texture, time, uniform, vec2, vec3, vec4 } from 'three/tsl'
import type { Assets } from './assets.ts'
import { BORDER } from './landscape.ts'
import { rgb } from './tsl.ts'

/** Lo que ve un bando: 1 en las casillas que ve ahora y en las que ha visto alguna vez. */
export interface Veil {
  size: number
  now: Uint8Array
  ever: Uint8Array
  /** Cambia cada vez que vuelve a mirar. */
  version: number
}

/** Lo rápido que se abre y se cierra. */
const PACE = 5
/** Lo que se deshilacha el borde, en casillas. */
const RAGGED = 2.4

/**
 * La niebla de guerra dibujada. Lo que nunca se ha visto queda bajo una nube de ceniza, y lo
 * que ya no se ve, apagado y casi sin color. Los bordes se abren y se cierran despacio.
 */
export class WarFog {
  /** 1 si hay niebla y 0 si se ve todo. */
  private readonly amount = uniform(0)
  private readonly map: DataTexture
  private readonly pixels: Uint8Array<ArrayBuffer>
  /** Dos números por casilla, visto ahora y visto alguna vez: adónde van y por dónde andan. */
  private readonly goal: Float32Array
  private readonly value: Float32Array
  private readonly soft: Float32Array
  private version = -1
  private fresh = true
  private readonly size: number

  constructor(size: number) {
    this.size = size
    const count = size * size * 2
    this.pixels = new Uint8Array(count)
    this.goal = new Float32Array(count)
    this.value = new Float32Array(count)
    this.soft = new Float32Array(count)
    this.map = new DataTexture(this.pixels, size, size, RGFormat, UnsignedByteType)
    this.map.magFilter = this.map.minFilter = LinearFilter
    this.map.wrapS = this.map.wrapT = ClampToEdgeWrapping
    this.map.needsUpdate = true
  }

  /** Al cambiar de partida, lo que se vea aparece de golpe. */
  reset(): void {
    this.version = -1
    this.fresh = true
    this.amount.value = 0
  }

  update(veil: Veil | null, dt: number): void {
    const { amount } = this
    if (!veil) {
      // Al acabar la partida la niebla se levanta poco a poco.
      amount.value = Math.max(0, amount.value - dt * 0.8)
      return
    }
    amount.value = 1
    if (veil.version !== this.version) this.aim(veil)
    this.version = veil.version
    const step = this.fresh ? 1 : 1 - Math.exp(-PACE * dt)
    this.fresh = false
    const { goal, value, pixels } = this
    for (let k = 0; k < goal.length; k++) {
      value[k]! += (goal[k]! - value[k]!) * step
      pixels[k] = value[k]! * 255 + 0.5
    }
    this.map.needsUpdate = true
  }

  /** Suaviza el dibujo a cuadros de la simulación: cada casilla se mezcla con sus vecinas. */
  private aim({ now, ever }: Veil): void {
    const { size, goal, soft } = this
    const last = size - 1
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const at = y * size + x
        const west = x > 0 ? at - 1 : at
        const east = x < last ? at + 1 : at
        soft[at * 2] = (now[west]! + now[at]! * 2 + now[east]!) / 4
        soft[at * 2 + 1] = (ever[west]! + ever[at]! * 2 + ever[east]!) / 4
      }
    }
    for (let y = 0; y < size; y++) {
      const north = (y > 0 ? y - 1 : y) * size
      const south = (y < last ? y + 1 : y) * size
      for (let x = 0; x < size; x++) {
        const at = (y * size + x) * 2
        for (let c = 0; c < 2; c++) goal[at + c] = (soft[(north + x) * 2 + c]! + soft[at + c]! * 2 + soft[(south + x) * 2 + c]!) / 4
      }
    }
  }

  /** Para lo que se dibuja encima: si se ha visto alguna vez cada punto del mapa y si se ve ahora, de 0 a 1. */
  seen(p: Node<'vec2'>): Node<'vec2'> {
    const spot = texture(this.map, p.div(this.size), 0)
    return mix(vec2(1), vec2(smoothstep(0.55, 0.95, spot.y), smoothstep(0.2, 0.8, spot.x)), this.amount)
  }

  /**
   * Lo último que se aplica a cada punto dibujado: la niebla de guerra y, encima, la bruma que
   * se traga el paisaje fuera del mapa y deja claro dónde acaba.
   */
  node(assets: Assets, haze: Color) {
    const { size } = this
    const half = size / 2
    return Fn(() => {
      const p = positionWorld.xz
      const wide = texture(assets.noise, p.mul(1 / 47)).toVar()
      const fine = texture(assets.noise, p.mul(1 / 17)).toVar()

      const lit = output.xyz.toVar()
      const torn = vec2(fine.x.add(wide.z), fine.z.add(wide.w)).sub(1).mul(RAGGED)
      const seen = texture(this.map, p.add(torn).div(size)).toVar()
      const now = smoothstep(0.2, 0.8, seen.x)
      const ever = smoothstep(0.25, 0.75, seen.y)
      const gray = dot(lit, vec3(0.2126, 0.7152, 0.0722))
      const faded = mix(vec3(gray), lit, 0.5).mul(vec3(0.33, 0.34, 0.39))
      // La nube se dibuja a ras de suelo, siguiendo la mirada: así no se adivina la silueta de lo que tapa.
      const eye = cameraPosition
      const flat = eye.xz.add(p.sub(eye.xz).mul(eye.y.div(eye.y.sub(positionWorld.y)))).toVar()
      // La ceniza se mueve muy despacio, en dos capas que se cruzan.
      const slow = time.mul(0.006)
      const cloud = texture(assets.noise, flat.mul(1 / 61).add(vec2(slow, slow.mul(0.4)))).x.mul(0.65).add(texture(assets.noise, flat.mul(1 / 23).sub(vec2(slow.mul(1.3), slow))).y.mul(0.35))
      const ash = mix(rgb('#2a2524'), rgb('#4b4341'), smoothstep(0.25, 0.8, cloud))
      const veiled = mix(ash, mix(faded, lit, now), ever)

      const out = p.sub(half).abs().sub(half)
      const drift = wide.x.mul(0.6).add(fine.y.mul(0.4))
      const distance = out.x.max(out.y).add(drift.sub(0.5).mul(9))
      const mist = smoothstep(-1.5, BORDER * 0.66, distance)
      return vec4(mix(mix(lit, veiled, this.amount), rgb(haze), mist), output.w)
    })()
  }

  dispose(): void {
    this.map.dispose()
  }
}
