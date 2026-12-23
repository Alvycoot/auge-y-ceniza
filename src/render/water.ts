import { Color, Mesh, MeshStandardNodeMaterial, PlaneGeometry, type Node } from 'three/webgpu'
import { exp, float, Fn, max, mix, normalize, positionWorld, property, smoothstep, texture, time, transformNormalToView, uniform, vec2, vec3, vec4 } from 'three/tsl'
import type { Assets } from './assets.ts'
import { BORDER, type Landscape } from './landscape.ts'
import type { Ambience } from './terrain.ts'

/**
 * Agua sencilla: color según la profundidad, ondas y espuma en la orilla.
 * El reflejo y los destellos del fondo llegarán en la fase de pulido.
 */
export function createWater(land: Landscape, assets: Assets, ambience: Ambience): Mesh | null {
  if (!land.map.hasWater) return null
  const { total } = land
  const shallow = uniform(new Color(ambience.agua.orilla))
  const deep = uniform(new Color(ambience.agua.fondo))
  const waterNormal = property('vec3', 'waterNormal')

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
    const sx = wave(vec2(0.35, 0)).sub(here)
    const sz = wave(vec2(0, 0.35)).sub(here)
    waterNormal.assign(transformNormalToView(normalize(vec3(sx.mul(-0.34), 1, sz.mul(-0.34)))))

    const bed = texture(land.depth, p.add(BORDER).add(0.25).div(total + 0.5)).toVar()
    const depth = max(bed.x.negate(), 0).toVar()
    const murk = float(1).sub(exp(depth.mul(-1.15))).toVar()
    const color = mix(shallow, deep, smoothstep(0.05, 0.92, murk.add(a.z.sub(0.5).mul(0.12)))).toVar()

    // Espuma: un hilo a la misma distancia de la orilla, que va y viene.
    const lap = bed.y.add(a.y.sub(0.5).mul(0.35)).sub(time.mul(0.6).add(a.x.mul(5)).sin().mul(0.06)).toVar()
    const foam = smoothstep(0.42, 0.24, lap).mul(smoothstep(0.02, 0.14, lap)).mul(smoothstep(0.28, 0.6, b.z)).mul(0.62).toVar()
    color.assign(mix(color, vec3(0.86, 0.92, 0.9), foam))
    return vec4(color, max(murk.mul(0.5).add(0.5), foam).mul(smoothstep(0, 0.06, depth)))
  })()
  material.normalNode = waterNormal
  material.roughnessNode = float(0.16)

  const mesh = new Mesh(new PlaneGeometry(total, total).rotateX(-Math.PI / 2), material)
  mesh.name = 'Agua'
  mesh.position.set(land.map.size / 2, 0, land.map.size / 2)
  mesh.receiveShadow = true
  return mesh
}
