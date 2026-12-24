import { ClampToEdgeWrapping, DataTexture, DataUtils, HalfFloatType, LinearFilter, NodeUpdateType, RedFormat, Vector2, type Node, type PerspectiveCamera } from 'three/webgpu'
import { bool, exp, float, Fn, getViewPosition, If, interleavedGradientNoise, Loop, max, mix, rtt, screenCoordinate, screenUV, smoothstep as tslSmoothstep, texture, time, uniform, uv, vec2, vec3, vec4 } from 'three/tsl'
import type { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import type { GameMap } from '../sim/map/types.ts'
import { clamp, lerp, smoothstep } from '../sim/maths.ts'
import type { Assets } from './assets.ts'
import type { Daylight } from './daylight.ts'
import { mirror } from './landscape.ts'
import { rgb } from './tsl.ts'
import type { WarFog } from './war-fog.ts'

/** Parte de la resolución a la que se calcula. */
const SCALE = 0.5
/** Puntos de cada mirada en los que se mira cuánta niebla hay. */
const STEPS = 8
/** Lo más largo que se recorre dentro de la niebla, en casillas. */
const LONGEST = 14
/** Lo que sube y baja su superficie, y lo que tarda en espesarse por debajo de ella, en casillas. */
const ROUGH = 0.55
const SOFT = 1.3
/** Poca y mucha niebla: a qué altura queda sobre el relieve medio, lo espesa que es y lo que llega a tapar. */
const THIN = { lift: -0.5, thick: 0.35, most: 0.34 }
const THICK = { lift: 0.55, thick: 0.62, most: 0.62 }
/** Casillas a la redonda con las que se compara cada punto para saber si está en un valle. */
const AROUND = 7
/** Altura de la cámara a la que empieza a quitarse y a la que ya no hay: la vista general tiene que quedar limpia. */
const FADE = { from: 92, to: 130 }
/** Casillas desde la cámara en las que la niebla empieza a verse, y en las que ya se ve entera. */
const NEAR = { from: 5, to: 24 }
/** Luz que le queda a la niebla que está a la sombra. */
const SHADE = 0.2
/** Brillo de lo que ya no se ve ahora mismo; el mismo que le da la niebla de guerra. */
const MEMORY = 0.36

type Texture = { sample(at: Node<'vec2'>): Node<'vec4'> }

/**
 * Niebla con volumen que se posa en los valles y sobre los lagos. Cada mirada recorre su último
 * tramo antes del suelo y suma la niebla que encuentra: por eso las copas y los tejados asoman.
 * Se calcula a media resolución y se amplía con cuidado de no manchar los bordes.
 *
 * No tiene nada que ver con la niebla de guerra: donde no se ha estado nunca, no se dibuja.
 */
export function createMist(map: GameMap, assets: Assets, camera: PerspectiveCamera, war: WarFog, light: Daylight, csm: CSMShadowNode | null, depth: Texture) {
  const { size } = map
  const pool = poolTexture(map)
  const eye = uniform(camera.position)
  const unproject = uniform(camera.projectionMatrixInverse)
  const world = uniform(camera.matrixWorld)
  const full = uniform(new Vector2(2, 2))
  const half = uniform(new Vector2(1, 1))
  const lift = uniform(0)
  const thick = uniform(0)
  const most = uniform(0)

  /** Hasta qué altura llega la niebla en un punto del mapa. */
  const levelAt = (p: Node<'vec3'>) => texture(pool, p.xz.div(size), 0).r.add(lift)
  /** Jirones que se mueven despacio y cambian con la altura, de 0 a 1. */
  const tatters = (p: Node<'vec3'>) => {
    const drift = time.mul(0.22)
    const wide = texture(assets.noise, p.xz.add(vec2(drift, drift.mul(0.35))).add(p.y.mul(vec2(0.9, 0.5))).mul(1 / 27), 0).x
    const fine = texture(assets.noise, vec2(p.z, p.x.negate()).add(vec2(drift.mul(-0.6), drift.mul(1.1))).add(p.y.mul(vec2(-0.7, 1.1))).mul(1 / 11), 0).y
    return wide.mul(0.62).add(fine.mul(0.38))
  }

  /** Cuánto sol llega a un punto en el aire, de 0 a 1, según los mismos mapas de sombras que usa la escena. */
  const sunAt = (p: Node<'vec3'>) => {
    const lit = float(1).toVar()
    const found = bool(false).toVar()
    for (const { shadow } of csm?.lights ?? []) {
      const { map: shade, matrix } = shadow!
      if (!shade?.depthTexture) continue
      If(found.not(), () => {
        const spot = (uniform(matrix).mul(vec4(p, 1)) as unknown as Node<'vec4'>).xyz.toVar()
        If(spot.xy.sub(0.5).abs().lessThan(0.49).all(), () => {
          found.assign(true)
          lit.assign(texture(shade.depthTexture!, vec2(spot.x, spot.y.oneMinus())).compare(spot.z).r)
        })
      })
    }
    return lit
  }

  // Cada punto guarda cuánto tapa la niebla, cuánta luz le da, a qué distancia está lo que tapa y si se ve ahora.
  const march = Fn(() => {
    // Un punto de cada cuatro de la imagen, siempre el mismo.
    const at = uv().mul(full).sub(0.25).floor().add(0.5).div(full).toVar()
    const seen = getViewPosition(at, depth.sample(at).r, unproject).toVar()
    const ground = world.mul(vec4(seen, 1)).xyz.toVar()
    const up = eye.sub(ground).normalize().toVar()
    const rise = up.y.max(0.2).toVar()
    // Bajo el agua no hay niebla: se empieza en la superficie.
    const from = ground.add(up.mul(max(ground.y.negate(), 0).div(rise))).toVar()
    const reach = levelAt(from).add(ROUGH).sub(from.y).div(rise).clamp(0, LONGEST).toVar()
    const veil = war.seen(ground.xz).toVar()
    const through = float(1).toVar()
    const shine = float(0).toVar()
    If(reach.mul(veil.x).greaterThan(0.02), () => {
      const step = reach.div(STEPS).toVar()
      // Cada punto empieza un poco más arriba o más abajo que sus vecinos: así las sombras no salen a rayas.
      const p = from.add(up.mul(reach.sub(step.mul(interleavedGradientNoise(screenCoordinate.xy))))).toVar()
      Loop(STEPS, () => {
        const puff = tatters(p).toVar()
        const deep = levelAt(p).add(puff.sub(0.5).mul(ROUGH * 2)).sub(p.y).div(SOFT).clamp().toVar()
        const kept = exp(deep.mul(puff.mul(0.9).add(0.35)).mul(thick).mul(step).negate()).toVar()
        // La parte de arriba recibe más luz que el fondo.
        shine.addAssign(through.mul(kept.oneMinus()).mul(deep.oneMinus().mul(0.6).add(0.4)).mul(sunAt(p).mul(1 - SHADE).add(SHADE)))
        through.mulAssign(kept)
        p.subAssign(up.mul(step))
      })
    })
    const cover = through.oneMinus().toVar()
    // Lo que está pegado a la cámara no se blanquea.
    const clear = tslSmoothstep(NEAR.from, NEAR.to, seen.z.negate())
    return vec4(cover.mul(mix(1, most, cover)).mul(veil.x).mul(clear), shine.div(cover.max(0.001)), seen.z, veil.y)
  })()
  const small = rtt(march, null, null, { type: HalfFloatType, resolutionScale: SCALE, depthBuffer: false })
  small.name = 'Niebla'

  /** Amplía mezclando los cuatro puntos vecinos, y cuenta menos el que esté a otra distancia. */
  const grown = Fn(() => {
    const here = getViewPosition(screenUV, depth.sample(screenUV).r, unproject).z.toVar()
    const spot = screenUV.mul(half).sub(0.5).toVar()
    const corner = spot.floor().toVar()
    const part = spot.fract().toVar()
    const sum = vec4(0).toVar()
    const total = float(0).toVar()
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const one = small.sample(corner.add(vec2(x + 0.5, y + 0.5)).div(half)).toVar()
      const near = (x ? part.x : part.x.oneMinus()).mul(y ? part.y : part.y.oneMinus()).add(0.001)
      const gap = one.z.sub(here).mul(4).toVar()
      const weight = near.div(gap.mul(gap).add(1)).toVar()
      sum.addAssign(one.mul(weight))
      total.addAssign(weight)
    }
    return sum.div(total)
  })

  const dim = rgb(light.above)
  const haze = rgb(light.haze)
  const on = uniform(1)
  /** La primera imagen lo calcula siempre: es cuando el motor apunta lo que hay que mantener al día. */
  let first = true

  return {
    /** Pone la niebla delante de una imagen. */
    over: (image: Node<'vec3'>) =>
      Fn(() => {
        // Va antes que la niebla para que las sombras de esta imagen ya estén hechas.
        const behind = image.toVar()
        const mist = grown().toVar()
        const color = mix(mix(haze, dim, 0.55).mul(0.62), haze.mul(1.1), mist.y).mul(mix(MEMORY, 1, mist.w))
        return vec3(mix(behind, color, mist.x.mul(on)))
      })(),
    /** `amount` es la niebla que hay: 1 es la de un amanecer, y con más sube hasta las lomas. `height` es la altura de la cámara. */
    update(amount: number, height: number, width: number, lines: number): void {
      const shown = 1 - smoothstep(FADE.from, FADE.to, height)
      full.value.set(width, lines)
      half.value.set(Math.floor(width * SCALE), Math.floor(lines * SCALE))
      lift.value = lerp(THIN.lift, THICK.lift, amount)
      thick.value = lerp(THIN.thick, THICK.thick, Math.min(1, amount))
      most.value = lerp(THIN.most, THICK.most, Math.min(1, amount))
      on.value = shown * clamp(amount * 8, 0, 1)
      small.updateBeforeType = on.value > 0 || first ? NodeUpdateType.FRAME : NodeUpdateType.NONE
      first = false
    },
    dispose(): void {
      small.dispose()
      pool.dispose()
    },
  }
}

export type Mist = ReturnType<typeof createMist>

/** La altura media del relieve alrededor de cada punto. Un valle queda por debajo de la suya, y una loma, por encima. */
function poolTexture({ size, heights }: GameMap): DataTexture {
  const n = size + 1
  let from = Float32Array.from(heights, (h) => Math.max(0, h))
  // Tres medias seguidas en cada dirección quedan tan suaves como una campana.
  for (let pass = 0; pass < 3; pass++) {
    for (const across of [true, false]) {
      const to = new Float32Array(from.length)
      const at = (line: number, k: number) => from[across ? line * n + mirror(k, size) : mirror(k, size) * n + line]!
      for (let line = 0; line < n; line++) {
        let sum = 0
        for (let k = -AROUND; k <= AROUND; k++) sum += at(line, k)
        for (let k = 0; k < n; k++) {
          to[across ? line * n + k : k * n + line] = sum / (2 * AROUND + 1)
          sum += at(line, k + AROUND + 1) - at(line, k - AROUND)
        }
      }
      from = to
    }
  }
  const pool = new DataTexture(Uint16Array.from(from, (h) => DataUtils.toHalfFloat(h)), n, n, RedFormat, HalfFloatType)
  pool.magFilter = pool.minFilter = LinearFilter
  pool.wrapS = pool.wrapT = ClampToEdgeWrapping
  pool.needsUpdate = true
  return pool
}
