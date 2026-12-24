import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardNodeMaterial, Sphere, Vector3 } from 'three/webgpu'
import {
  abs,
  dFdx,
  dFdy,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  If,
  int,
  max,
  min,
  mix,
  normalWorldGeometry,
  normalize,
  positionWorld,
  property,
  select,
  sin,
  smoothstep,
  texture,
  time,
  transformNormalToView,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type ambientes from '../data/ambientes.json'
import { layerOf, type Assets } from './assets.ts'
import { BORDER, SUBDIV, type Landscape } from './landscape.ts'
import { colorList, floatList } from './tsl.ts'

export type Ambience = (typeof ambientes)['llanura']

/** Orden de los colores del suelo; los cinco primeros coinciden con las capas de relieve. */
const TONES = ['hierba', 'tierra', 'arena', 'roca', 'nieve', 'hierbaSeca'] as const
/** Casillas que ocupa cada textura antes de repetirse. */
const TILE_SPAN = [7, 5.5, 9, 6, 9]
/** Cuánto se marca el relieve de cada superficie. */
const RELIEF = [1.5, 1.5, 0.95, 1.25, 1.1]
const ROCK = layerOf('roca')
/** Tamaño de las dos redes de luz del fondo del agua. */
const NET = [1 / 6, 1 / 4.6] as const

export interface TerrainOptions {
  relief: boolean
  /** Luces en el fondo del agua. */
  caustics: boolean
}

export function createTerrain(land: Landscape, assets: Assets, ambience: Ambience, options: TerrainOptions): Group {
  const group = new Group()
  group.name = 'Terreno'
  const material = createGroundMaterial(land, assets, ambience, options)
  for (const geometry of createChunks(land)) {
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.matrixAutoUpdate = false
    group.add(mesh)
  }
  return group
}

/** Trocea el terreno para que la cámara solo dibuje lo que ve. */
function createChunks(land: Landscape): BufferGeometry[] {
  const { side, total, heights } = land
  const perSide = Math.round(total / 40)
  const quads = (total * SUBDIV) / perSide
  const n = quads + 1

  const indices = new Uint16Array(quads * quads * 6)
  let k = 0
  for (let j = 0; j < quads; j++) {
    for (let i = 0; i < quads; i++) {
      const a = j * n + i
      indices.set([a, a + n, a + 1, a + 1, a + n, a + n + 1], k)
      k += 6
    }
  }
  const index = new BufferAttribute(indices, 1)

  const chunks: BufferGeometry[] = []
  for (let cy = 0; cy < perSide; cy++) {
    for (let cx = 0; cx < perSide; cx++) {
      const position = new Float32Array(n * n * 3)
      const normal = new Float32Array(n * n * 3)
      let low = Infinity
      let high = -Infinity
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          const u = cx * quads + i
          const v = cy * quads + j
          const o = (j * n + i) * 3
          const h = heights[v * side + u]!
          position[o] = u / SUBDIV - BORDER
          position[o + 1] = h
          position[o + 2] = v / SUBDIV - BORDER
          low = Math.min(low, h)
          high = Math.max(high, h)
          const dx = (heights[v * side + Math.min(side - 1, u + 1)]! - heights[v * side + Math.max(0, u - 1)]!) * (SUBDIV / 2)
          const dz = (heights[Math.min(side - 1, v + 1) * side + u]! - heights[Math.max(0, v - 1) * side + u]!) * (SUBDIV / 2)
          const len = Math.sqrt(dx * dx + 1 + dz * dz)
          normal[o] = -dx / len
          normal[o + 1] = 1 / len
          normal[o + 2] = -dz / len
        }
      }
      const geometry = new BufferGeometry()
      geometry.setIndex(index)
      geometry.setAttribute('position', new BufferAttribute(position, 3))
      geometry.setAttribute('normal', new BufferAttribute(normal, 3))
      const span = quads / SUBDIV
      const center = new Vector3((cx + 0.5) * span - BORDER, (low + high) / 2, (cy + 0.5) * span - BORDER)
      geometry.boundingSphere = new Sphere(center, Math.hypot(span / 2, span / 2, (high - low) / 2))
      chunks.push(geometry)
    }
  }
  return chunks
}

function createGroundMaterial(land: Landscape, assets: Assets, ambience: Ambience, { relief, caustics }: TerrainOptions): MeshStandardNodeMaterial {
  const dark = colorList(TONES.map((id) => ambience.suelo[id][0]!))
  const light = colorList(TONES.map((id) => ambience.suelo[id][1]!))
  const forestFloor = uniform(new Color(ambience.sotobosque))
  const spans = floatList(TILE_SPAN)
  const strengths = floatList(RELIEF)
  const wetness = land.map.hasWater ? 1 : 0
  /** Vetas de la roca: lucen en las mesetas, pero en una sierra grande parecerían una huella dactilar. */
  const layered = { desierto: 0.85, llanura: 0.25, bosque: 0.25, paso: 0.03 }[land.map.settings.tipo]
  /** Altura a la que deja de crecer la hierba. */
  const treeline = land.map.settings.tipo === 'paso' ? 4.6 : 50

  const material = new MeshStandardNodeMaterial()
  material.name = 'Suelo'
  // Un solo cálculo produce color, relieve y brillo; estas variables los reparten.
  const groundNormal = property('vec3', 'groundNormal')
  const groundRough = property('float', 'groundRough')

  material.colorNode = Fn(() => {
    const world = positionWorld
    const p = world.xz.toVar()
    const smooth = normalWorldGeometry.toVar()

    // Ruidos a tres escalas y girados entre sí, para que nada se repita a la vista.
    const wide = texture(assets.noise, p.mul(1 / 93)).toVar()
    const mid = texture(assets.noise, vec2(p.x.mul(0.8).sub(p.y.mul(0.6)), p.x.mul(0.6).add(p.y.mul(0.8))).mul(1 / 31)).toVar()
    const fine = texture(assets.noise, vec2(p.x.mul(0.28).add(p.y.mul(0.96)), p.y.mul(0.28).sub(p.x.mul(0.96))).mul(1 / 8.7)).toVar()

    // --- Qué superficie hay aquí. Los bordes entre casillas se deshilachan con ruido.
    const warp = mid.zw.add(fine.xy).sub(1).mul(0.85)
    const where = p.add(BORDER).add(warp).div(land.total)
    const cover = texture(land.cover, where).toVar()
    const tone = texture(land.tone, where).toVar()
    const steep = smoothstep(0.84, 0.66, smooth.y.add(fine.z.sub(0.5).mul(0.12)))
    const bald = smoothstep(treeline - 1.2, treeline, world.y.add(mid.x.sub(0.5).mul(1.6)))
    const rock = max(cover.z, max(steep, bald)).toVar()
    const snow = cover.w.mul(smoothstep(0.62, 0.8, smooth.y)).toVar()
    const sand = cover.y.mul(rock.oneMinus()).toVar()
    const dirt = cover.x.mul(rock.oneMinus()).mul(sand.oneMinus()).toVar()
    const grass = max(float(0.001), float(1).sub(max(rock, snow)).sub(sand).sub(dirt)).toVar()

    // Solo se dibujan las dos superficies que más pesan en cada punto.
    const first = int(0).toVar()
    const second = int(0).toVar()
    const w1 = grass.toVar()
    const w2 = float(0).toVar()
    const consider = (layer: number, weight: typeof grass) => {
      If(weight.greaterThan(w1), () => {
        second.assign(first)
        w2.assign(w1)
        first.assign(layer)
        w1.assign(weight)
      }).ElseIf(weight.greaterThan(w2), () => {
        second.assign(layer)
        w2.assign(weight)
      })
    }
    consider(1, dirt)
    consider(2, sand)
    consider(3, rock.mul(snow.oneMinus()).toVar())
    consider(4, snow)

    // --- Relieve de cada una.
    const flatNormal = normalize(dFdx(world).cross(dFdy(world))).toVar()
    flatNormal.mulAssign(select(flatNormal.y.lessThan(0), float(-1), float(1)))
    const faceted = mix(smooth, flatNormal, rock.mul(snow.oneMinus()).mul(0.55)).toVar()
    const h1 = float(0.5).toVar()
    const h2 = float(0.5).toVar()
    const bump = vec3(0).toVar()
    const rough = float(0.92).toVar()
    const share = w2.div(w1.add(w2)).toVar()

    if (relief) {
      const ddx = dFdx(world).toVar()
      const ddy = dFdy(world).toVar()
      const lattice = wide.y.mul(9).toVar()
      const cell = floor(lattice).toVar()
      const jumpA = sin(vec2(3.1, 7.3).mul(cell)).toVar()
      const jumpB = sin(vec2(3.1, 7.3).mul(cell.add(1))).toVar()
      const between = fract(lattice).toVar()
      const facingX = abs(smooth.x).greaterThan(abs(smooth.z)).toVar()
      const cliff = smooth.y.lessThan(0.74).toVar()

      /** Lee una superficie en dos posiciones distintas y las funde: así no se ve el patrón. */
      const read = (layer: typeof first) => {
        const scale = float(1).div(spans(layer)).toVar()
        const onCliff = layer.equal(ROCK).and(cliff).toVar()
        // En las paredes de roca la imagen se proyecta de lado para que no se estire.
        const project = (v: typeof ddx) => select(onCliff, select(facingX, v.zy, v.xy), v.xz).mul(scale)
        const uv = project(world as unknown as typeof ddx).toVar()
        const gx = project(ddx).toVar()
        const gy = project(ddy).toVar()
        const a = texture(assets.surfaces, uv.add(jumpA)).depth(layer).grad(gx, gy).toVar()
        const b = texture(assets.surfaces, uv.add(jumpB)).depth(layer).grad(gx, gy).toVar()
        const s = mix(a, b, smoothstep(0.25, 0.75, between.sub(a.w.sub(b.w).mul(0.35)))).toVar()
        const t = s.xy.mul(2).sub(1).mul(strengths(layer)).toVar()
        const tilt = select(onCliff, select(facingX, vec3(0, t.y, t.x), vec3(t.x, t.y, 0)), vec3(t.x, 0, t.y))
        return { tilt: tilt.toVar(), rough: s.z, height: s.w }
      }

      const one = read(first)
      bump.assign(one.tilt)
      rough.assign(one.rough)
      h1.assign(one.height)
      If(share.greaterThan(0.02), () => {
        const two = read(second)
        h2.assign(two.height)
        // Lo que sobresale tapa a lo otro: la arena se cuela entre las piedras.
        share.assign(smoothstep(0.38, 0.62, share.add(h2.sub(h1).mul(0.3))))
        bump.assign(mix(bump, two.tilt, share))
        rough.assign(mix(rough, two.rough, share))
        h1.assign(mix(h1, h2, share))
      }).Else(() => {
        share.assign(0)
      })
    } else {
      share.assign(smoothstep(0.38, 0.62, share.add(fine.y.sub(0.5).mul(0.3))))
      h1.assign(fine.y.mul(0.5).add(0.25))
    }

    // --- Color: siempre de la paleta propia, nunca de la foto.
    const vary = wide.x.mul(0.5).add(mid.x.mul(0.35)).add(fine.x.mul(0.15)).toVar()
    const strata = sin(world.y.mul(3.4).add(mid.y.mul(5)).add(wide.z.mul(4))).mul(0.5).add(0.5)
    const paint = (layer: typeof first) => {
      const k = select(layer.equal(ROCK), mix(vary, strata, layered), vary).toVar()
      const base = mix(dark(layer), light(layer), smoothstep(0.1, 0.9, k))
      const dry = mix(dark(int(5)), light(int(5)), smoothstep(0.1, 0.9, vary))
      const dryness = smoothstep(0.25, 0.85, tone.x.add(mid.y.sub(0.5).mul(0.5)))
      return select(layer.equal(0), mix(base, dry, dryness), base)
    }
    const color = mix(paint(first), paint(second), share).toVar()
    // Bajo los árboles, hojarasca oscura.
    const litter = smoothstep(0.12, 0.8, tone.y.add(fine.w.sub(0.5).mul(0.35))).mul(rock.oneMinus()).mul(snow.oneMinus())
    color.assign(mix(color, forestFloor.mul(mix(0.75, 1.35, fine.x)), litter.mul(0.8)))
    // Los huecos del relieve quedan más oscuros y los picos más claros.
    color.mulAssign(mix(0.74, 1.2, h1))

    if (wetness) {
      const wet = smoothstep(0.34, 0.04, world.y.add(mid.w.mul(0.12))).toVar()
      color.mulAssign(mix(1, 0.58, wet))
      rough.assign(mix(rough, 0.5, wet.mul(0.8)))
      if (caustics) {
        const ddx = dFdx(world).xz.toVar()
        const ddy = dFdy(world).xz.toVar()
        If(world.y.lessThan(0), () => {
          // Dos redes de luz que se cruzan: solo brilla donde coinciden, y por eso el dibujo cambia sin parar.
          const drift = time.mul(0.045)
          const sway = fine.xy.sub(0.5).mul(0.05)
          const one = texture(assets.caustics, p.mul(NET[0]).add(sway).add(vec2(drift, drift.mul(0.4)))).grad(ddx.mul(NET[0]), ddy.mul(NET[0])).r
          const two = texture(assets.caustics, vec2(p.y, p.x.negate()).mul(NET[1]).sub(sway).add(vec2(drift.mul(-0.7), drift))).grad(ddx.yx.mul(NET[1]), ddy.yx.mul(NET[1])).g
          color.mulAssign(min(one, two).mul(smoothstep(-0.03, -0.35, world.y)).mul(exp(world.y)).mul(4.8).add(1))
        })
      }
    }

    groundNormal.assign(transformNormalToView(normalize(faceted.add(bump.sub(faceted.mul(dot(bump, faceted)))))))
    groundRough.assign(rough.clamp(0.35, 1))
    return vec4(color, 1)
  })()
  material.normalNode = groundNormal
  material.roughnessNode = groundRough
  return material
}
