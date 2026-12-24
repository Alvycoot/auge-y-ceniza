import { DoubleSide, FrontSide, MeshSSSNodeMaterial, MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import { attribute, cos, float, Fn, int, mix, positionGeometry, select, sin, time, uniform, vec3, vec4 } from 'three/tsl'
import type { TeamColors } from '../liveries.ts'
import { letSunThrough } from '../translucent.ts'
import { colorList, rgb } from '../tsl.ts'

/**
 * Datos de cada copia:
 *  - `place`: x, altura, z y cuánto se estira a lo alto.
 *  - `state`: bando, nivel y cuánto sube el terreno hacia el este y hacia el sur.
 *    El nivel es, según lo que se dibuje, la altura a la que va la obra, lo crecida que
 *    está la siembra, el momento del giro de las aspas o si el sitio vale.
 */
const place = () => attribute<'vec4'>('place', 'vec4')
const state = () => attribute<'vec4'>('state', 'vec4')

/** Lo que cambia de unos dibujos a otros. */
export type Look = 'acabado' | 'obra' | 'siembra' | 'aspas' | 'fantasma'

/** Quién pone el color, según la máscara de cada vértice multiplicada por 8: el principal del bando, el secundario o la siembra. */
const PRIMARY = 8
const SECONDARY = 2
const PLANT = 4
/** Cuánta luz deja pasar la siembra. Se cambia sin rehacer nada, porque los edificios duran más que un mapa. */
export const CROP_LIGHT = uniform(0)
/** Vueltas por segundo de un molino, en radianes. */
const SPIN = 0.75

export function createBuildingMaterial(look: Look, teams: TeamColors): MeshStandardNodeMaterial {
  const material = look === 'siembra' ? new MeshSSSNodeMaterial({ roughness: 0.85 }) : new MeshStandardNodeMaterial({ roughness: 0.85 })
  material.name = `Edificio ${look}`
  const paint = attribute<'vec4'>('paint', 'vec4')
  const kind = int(paint.w.mul(8).add(0.5))
  const level = state().y

  material.positionNode = Fn(() => {
    const p = positionGeometry.toVar()
    if (look === 'aspas') {
      const angle = time.mul(SPIN).add(level)
      p.assign(vec3(p.x.mul(cos(angle)).sub(p.y.mul(sin(angle))), p.x.mul(sin(angle)).add(p.y.mul(cos(angle))), p.z))
    } else if (look === 'siembra') {
      const plant = select(kind.equal(PLANT), float(1), float(0)).toVar()
      p.y.mulAssign(mix(float(1), level, plant))
      const gust = time.mul(1.7).add(place().x.add(p.x).mul(0.7)).add(place().z.mul(0.4))
      p.x.addAssign(sin(gust).mul(p.y).mul(plant).mul(0.12))
    }
    const lift = p.y.mul(place().w).add(p.x.mul(state().z)).add(p.z.mul(state().w))
    return vec3(p.x, lift, p.z).add(place().xyz)
  })()

  const side = int(state().x.add(0.5))
  const own = paint.xyz.mul(2)
  const green = mix(rgb('#6f8f2c'), rgb('#d9ae45'), level.mul(1.5).sub(0.55).clamp())
  const plain = look === 'siembra' ? select(kind.equal(PLANT), green, vec3(1)) : vec3(1)
  const tint: Node<'vec3'> = select(kind.equal(PRIMARY), colorList(teams.primary)(side), select(kind.equal(SECONDARY), colorList(teams.secondary)(side), plain))
  material.colorNode = vec4(own.mul(tint), 1)
  if (material instanceof MeshSSSNodeMaterial) letSunThrough(material, own.mul(tint), select(kind.equal(PLANT), float(1), float(0)), { deep: 0.2, strength: CROP_LIGHT })
  // Al modelo le faltan las caras que no se ven nunca, así que la sombra la dan las de fuera.
  material.shadowSide = FrontSide

  if (look === 'obra') {
    // Solo se dibuja lo que ya está levantado; por dentro también se ve.
    material.side = material.shadowSide = DoubleSide
    material.maskNode = positionGeometry.y.lessThan(level)
  } else if (look === 'fantasma') {
    material.transparent = true
    const tone = select(level.greaterThan(0.5), rgb('#8fd66a'), rgb('#ff4a33'))
    material.colorNode = vec4(mix(own.mul(tint), tone, 0.55), 0.62)
    material.emissiveNode = tone.mul(0.12)
  }
  return material
}
