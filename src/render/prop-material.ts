import { MeshSSSNodeMaterial, MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import { abs, attribute, cos, dFdx, dFdy, dot, float, Fn, If, int, max, mix, normalize, normalLocal, normalWorldGeometry, positionLocal, positionWorld, property, select, sin, smoothstep, texture, time, transformNormalToView, vec3, vec4 } from 'three/tsl'
import { layerOf, type Assets } from './assets.ts'
import { letSunThrough, type Leaves } from './translucent.ts'

const place = () => attribute<'vec4'>('place', 'vec4')
const look = () => attribute<'vec4'>('look', 'vec4')

/** Coloca cada copia en su sitio: tamaño, giro, posición y, si hace falta, viento. */
export function placeInstance(sway: number) {
  return Fn(() => {
    const at = place()
    const shape = look()
    const p = positionLocal.mul(vec3(at.w, at.w.mul(shape.w), at.w)).toVar()
    const c = shape.x
    const s = shape.y
    const turned = vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s))).toVar()
    const n = normalLocal.toVar()
    normalLocal.assign(vec3(n.x.mul(c).add(n.z.mul(s)), n.y, n.z.mul(c).sub(n.x.mul(s))))
    if (sway > 0) {
      // Ráfagas que recorren el mapa: lo alto se mece y el pie queda quieto.
      const gust = time.mul(1.5).add(at.x.mul(0.31)).add(at.z.mul(0.23)).toVar()
      const lift = p.y.mul(p.y).mul(sway).toVar()
      turned.x.addAssign(sin(gust).add(sin(gust.mul(2.3)).mul(0.35)).mul(lift))
      turned.z.addAssign(cos(gust.mul(0.8)).mul(lift).mul(0.6))
    }
    return turned.add(at.xyz)
  })()
}

export interface PropMaterialOptions {
  name: string
  /** Color de las zonas teñibles según el tinte de cada copia (0-1). */
  tint?: (t: Node<'float'>) => Node<'vec3'>
  sway?: number
  roughness?: number
  metalness?: number
  /** Multiplica la luz propia; solo para el fuego. */
  glow?: number
  /** Las zonas teñibles son hojas que el sol atraviesa. */
  leaves?: Leaves
}

export function createPropMaterial({ name, tint, sway = 0, roughness = 0.88, metalness = 0, glow = 0, leaves }: PropMaterialOptions): MeshStandardNodeMaterial {
  const material = leaves ? new MeshSSSNodeMaterial({ roughness, metalness }) : new MeshStandardNodeMaterial({ roughness, metalness })
  material.name = name
  material.positionNode = placeInstance(sway)
  const paint = attribute<'vec4'>('color', 'vec4')
  const base = paint.xyz.mul(2)
  const color = tint ? mix(base, base.mul(tint(look().z)), paint.w) : base
  material.colorNode = vec4(color, 1)
  if (material instanceof MeshSSSNodeMaterial) letSunThrough(material, color, paint.w, leaves!)
  if (glow > 0) {
    // El fuego no recibe luz: la da.
    material.colorNode = vec4(0, 0, 0, 1)
    const flicker = sin(time.mul(11).add(place().x)).mul(0.12).add(sin(time.mul(17.3)).mul(0.08)).add(1)
    material.emissiveNode = mix(vec3(1, 0.42, 0.045), vec3(1, 0.13, 0.008), smoothstep(0.1, 0.7, positionWorld.y.sub(place().y))).mul(flicker).mul(glow)
  }
  return material
}

/** Sillares de ruinas y muros, con el relieve y el brillo de la textura de piedra. */
export function createStoneMaterial(assets: Assets, dark: Node<'vec3'>, light: Node<'vec3'>, relief: boolean): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial()
  material.name = 'Sillares'
  material.positionNode = placeInstance(0)
  const stoneNormal = property('vec3', 'stoneNormal')
  const stoneRough = property('float', 'stoneRough')
  const layer = int(layerOf('muro'))

  material.colorNode = Fn(() => {
    const world = positionWorld
    const geo = normalWorldGeometry.toVar()
    const patch = texture(assets.noise, world.xz.add(world.y.mul(0.7)).mul(1 / 11)).toVar()
    const height = float(0.6).toVar()
    const rough = float(0.88).toVar()
    const tilt = vec3(0).toVar()

    if (relief) {
      // La imagen se proyecta por el lado hacia el que mira cada cara.
      const onTop = geo.y.greaterThan(0.6).toVar()
      const facingX = abs(geo.x).greaterThan(abs(geo.z)).toVar()
      const project = (v: Node<'vec3'>) => select(onTop, v.xz, select(facingX, v.zy, v.xy)).mul(1 / 2.6)
      const s = texture(assets.surfaces, project(world)).depth(layer).grad(project(dFdx(world)), project(dFdy(world))).toVar()
      const t = s.xy.mul(2).sub(1).mul(1.25).toVar()
      tilt.assign(select(onTop, vec3(t.x, 0, t.y), select(facingX, vec3(0, t.y, t.x), vec3(t.x, t.y, 0))))
      height.assign(s.w)
      rough.assign(s.z)
    }

    const color = mix(dark, light, smoothstep(0.1, 0.9, patch.x.mul(0.7).add(patch.y.mul(0.3)))).mul(mix(0.5, 1.12, height)).toVar()
    // Musgo en lo que mira al cielo y al pie de los muros.
    const foot = smoothstep(0.55, 0, world.y.sub(place().y))
    const moss = smoothstep(0.5, 0.8, patch.z.mul(0.6).add(max(geo.y, 0).mul(0.3)).add(foot.mul(0.35)))
    If(moss.greaterThan(0), () => {
      color.assign(mix(color, vec3(0.13, 0.17, 0.05).mul(mix(0.7, 1.5, patch.w)), moss.mul(0.75)))
    })
    stoneNormal.assign(transformNormalToView(normalize(geo.add(tilt.sub(geo.mul(dot(tilt, geo)))))))
    stoneRough.assign(rough.clamp(0.4, 1))
    return vec4(color, 1)
  })()
  material.normalNode = stoneNormal
  material.roughnessNode = stoneRough
  return material
}
