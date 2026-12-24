import { Color, Group, Mesh, MeshStandardNodeMaterial, PlaneGeometry, type Node } from 'three/webgpu'
import { cameraPosition, exp, float, Fn, max, mix, normalize, positionWorld, property, reflect, smoothstep, texture, time, transformNormalToView, uniform, vec2, vec3, vec4 } from 'three/tsl'
import type { Assets } from './assets.ts'
import type { Daylight } from './daylight.ts'
import { BORDER, SUBDIV, type Landscape } from './landscape.ts'
import type { Mirror } from './mirror.ts'
import type { Ambience } from './terrain.ts'
import { rgb } from './tsl.ts'

/** Casillas por lado de cada trozo de agua. */
const CHUNK = 16
/** Altura de las nubes que se reflejan. */
const CLOUDS = 16
/** Lo que tapa el agua en la orilla; con la profundidad, tapa del todo. */
const THIN = 0.58
/** Lo que refleja mirada desde arriba (más, si hay algo que enseñar), y lo que llega a sumar mirada de lado. */
const FRESNEL = { sky: 0.07, mirror: 0.16, more: 0.75, power: 2.2 }

/** Color según la profundidad, ondas, espuma en la orilla y el cielo reflejado. Con `mirror` se refleja además todo lo que hay cerca. */
export function createWater(land: Landscape, assets: Assets, ambience: Ambience, light: Daylight, mirror: Mirror | null): Group | null {
  if (!land.map.hasWater) return null
  const material = createWaterMaterial(land, assets, ambience, light, mirror)
  const plane = new PlaneGeometry(CHUNK, CHUNK).rotateX(-Math.PI / 2)
  const group = new Group()
  group.name = 'Agua'
  for (let y = 0; y < land.total; y += CHUNK) {
    for (let x = 0; x < land.total; x += CHUNK) {
      if (!isWet(land, x, y)) continue
      const mesh = new Mesh(plane, material)
      mesh.position.set(x - BORDER + CHUNK / 2, 0, y - BORDER + CHUNK / 2)
      mesh.receiveShadow = true
      // Lo demás transparente, como el humo o las señales, va encima.
      mesh.renderOrder = -1
      group.add(mesh)
    }
  }
  return group
}

/** ¿Hay algo de agua en este trozo? */
function isWet({ heights, side }: Landscape, x: number, y: number): boolean {
  for (let j = 0; j <= CHUNK * SUBDIV; j++) {
    for (let i = 0; i <= CHUNK * SUBDIV; i++) if (heights[(y * SUBDIV + j) * side + x * SUBDIV + i]! < 0) return true
  }
  return false
}

function createWaterMaterial(land: Landscape, assets: Assets, ambience: Ambience, light: Daylight, mirror: Mirror | null): MeshStandardNodeMaterial {
  const { total } = land
  const shallow = uniform(new Color(ambience.agua.orilla))
  const deep = uniform(new Color(ambience.agua.fondo))
  const waterNormal = property('vec3', 'waterNormal')
  const waterShine = property('vec3', 'waterShine')

  const material = new MeshStandardNodeMaterial({ transparent: true, depthWrite: false, metalness: 0 })
  material.name = 'Agua'
  material.colorNode = Fn(() => {
    const p = positionWorld.xz
    const drift = time.mul(0.018)
    const a = texture(assets.noise, p.mul(1 / 13).add(vec2(drift, drift.mul(0.6)))).toVar()
    const b = texture(assets.noise, vec2(p.y, p.x.negate()).mul(1 / 7.3).add(vec2(drift.mul(-1.3), drift))).toVar()
    // La pendiente de las ondas sale de comparar dos puntos vecinos del ruido.
    const wave = (offset: Node<'vec2'>) =>
      texture(assets.noise, p.add(offset).mul(1 / 13).add(vec2(drift, drift.mul(0.6)))).x
        .add(texture(assets.noise, vec2(p.y.add(offset.y), p.x.add(offset.x).negate()).mul(1 / 7.3).add(vec2(drift.mul(-1.3), drift))).y)
    const here = a.x.add(b.y)
    const slope = vec2(wave(vec2(0.35, 0)), wave(vec2(0, 0.35))).sub(here).mul(-0.34).toVar()
    const normal = normalize(vec3(slope.x, 1, slope.y)).toVar()
    waterNormal.assign(transformNormalToView(normal))

    const bed = texture(land.depth, p.add(BORDER).add(0.25).div(total + 0.5)).toVar()
    const depth = max(bed.x.negate(), 0).toVar()
    const murk = float(1).sub(exp(depth.mul(-1.15))).toVar()
    const color = mix(shallow, deep, smoothstep(0.05, 0.92, murk.add(a.z.sub(0.5).mul(0.12)))).toVar()

    // Espuma: un hilo a la misma distancia de la orilla, que va y viene.
    const lap = bed.y.add(a.y.sub(0.5).mul(0.35)).sub(time.mul(0.6).add(a.x.mul(5)).sin().mul(0.06)).toVar()
    const foam = smoothstep(0.42, 0.24, lap).mul(smoothstep(0.02, 0.14, lap)).mul(smoothstep(0.28, 0.6, b.z)).mul(0.62).toVar()
    color.assign(mix(color, vec3(0.86, 0.92, 0.9), foam))

    // El cielo reflejado, con nubes que pasan despacio. A ellas las ondas las mueven menos: así no parecen mármol.
    const eye = normalize(cameraPosition.sub(positionWorld)).toVar()
    const bounce = reflect(eye.negate(), normalize(vec3(slope.x.mul(0.3), 1, slope.y.mul(0.3)))).toVar()
    const above = p.add(bounce.xz.div(max(bounce.y, 0.15)).mul(CLOUDS))
    const clouds = texture(assets.noise, above.mul(1 / 71).add(vec2(drift.mul(0.35), drift.mul(0.2)))).x
    const seen = mix(rgb(light.above).mul(0.65), vec3(1), smoothstep(0.45, 1, clouds).mul(0.3)).toVar()
    if (mirror) {
      const near = mirror.sample((mirror.uvNode as Node<'vec2'>).add(slope.mul(0.09)))
      seen.assign(seen.mul(near.a.oneMinus()).add(near.rgb))
    }
    // Fresnel: cuanto más de lado se mira, más refleja y menos deja ver lo que hay debajo.
    const fresnel = normal.dot(eye).saturate().oneMinus().pow(FRESNEL.power).mul(FRESNEL.more).add(mirror ? FRESNEL.mirror : FRESNEL.sky).mul(foam.oneMinus()).toVar()
    const body = max(murk.mul(1 - THIN).add(THIN), foam).mul(fresnel.oneMinus()).toVar()
    const alpha = body.add(fresnel).toVar()
    waterShine.assign(seen.mul(fresnel).div(alpha))
    return vec4(color.mul(body).div(alpha), alpha.mul(smoothstep(0, 0.06, depth)))
  })()
  material.normalNode = waterNormal
  material.emissiveNode = waterShine
  material.roughnessNode = float(0.16)
  return material
}
