import { FrontSide, MeshStandardNodeMaterial, type DataTexture, type Node } from 'three/webgpu'
import { attribute, float, Fn, int, mix, normalView, positionViewDirection, select, texture, uniform, vec2, vec3, vec4, vertexIndex } from 'three/tsl'
import pelajes from '../../data/pelajes.json'
import type { TeamColors } from '../liveries.ts'
import { colorList } from '../tsl.ts'
import { contour } from './contour.ts'

/**
 * Datos de cada copia:
 *  - `place`: x, altura, z e inclinación del suelo hacia delante.
 *  - `pose`: fila de la animación, fila de la anterior, cuánto pesa la anterior y, juntos en
 *    un número, el bando y las dos piezas de quita y pon que lleva (`packWorn`).
 *  - `face`: hacia dónde mira (x, z), tamaño y un número al azar fijo.
 */
const place = () => attribute<'vec4'>('place', 'vec4')
const pose = () => attribute<'vec4'>('pose', 'vec4')
const face = () => attribute<'vec4'>('face', 'vec4')

/** Junta en un número el bando, la herramienta y la carga. */
export const packWorn = (player: number, tool: number, load: number): number => player + tool * 8 + load * 128
const worn = () => int(pose().w.add(0.5))

/**
 * Coloca cada vértice leyendo su posición de la textura de animaciones. Las medidas van como
 * datos y no escritas en el programa: así es el mismo para todos los modelos y la gráfica solo
 * lo prepara una vez.
 */
function animate(frames: DataTexture) {
  const { width, height } = frames.image as { width: number; height: number }
  return Fn(() => {
    const column = float(vertexIndex).add(0.5).mul(uniform(1 / width)).toVar()
    const tall = uniform(1 / height)
    const at = (row: Node<'float'>) => texture(frames, vec2(column, row.add(0.5).mul(tall)), 0)
    const now = pose()
    const first = at(now.x).toVar()
    const p = mix(first.xyz, at(now.y).xyz, now.z).mul(face().z).toVar()
    // Las piezas que no lleva puestas se encogen hasta desaparecer.
    const part = int(first.w.add(0.5)).toVar()
    const has = worn().toVar()
    p.mulAssign(select(part.equal(0).or(part.equal(has.shiftRight(3).bitAnd(15))).or(part.equal(has.shiftRight(7))), float(1), float(0)))
    const look = face()
    const ground = place()
    // En cuesta, los cascos de delante quedan más altos que los de atrás.
    p.y.addAssign(p.z.mul(ground.w))
    return vec3(p.x.mul(look.y).add(p.z.mul(look.x)), p.y, p.z.mul(look.y).sub(p.x.mul(look.x))).add(ground.xyz)
  })()
}

/** Material de las unidades: un solo dibujo para todos los bandos y pelajes. */
export function createUnitMaterial(name: string, frames: DataTexture, teams: TeamColors): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial()
  material.name = `Unidad ${name}`
  material.positionNode = animate(frames)
  // Al modelo le faltan las caras que no se ven nunca, así que la sombra la dan las de fuera.
  material.shadowSide = FrontSide

  const coats = colorList(pelajes)
  const paint = attribute<'vec4'>('paint', 'vec4')
  const kind = int(paint.w.mul(8).add(0.5)).toVar()
  const side = worn().bitAnd(7)
  const coat = coats(int(face().w.mul(pelajes.length)))
  const primary = colorList(teams.primary)(side)
  const tint = select(kind.equal(1), primary, select(kind.equal(2), colorList(teams.secondary)(side), select(kind.equal(3), coat, vec3(1))))
  material.colorNode = vec4(paint.xyz.mul(2).mul(tint), 1)
  const metal = select(kind.equal(4), float(1), float(0))
  material.roughnessNode = mix(float(0.82), float(0.38), metal)
  material.metalnessNode = metal.mul(0.3)
  // El contorno tira al color del bando y brilla más donde la cara se ve de canto (Fresnel).
  const slant = normalView.dot(positionViewDirection).saturate().oneMinus()
  material.emissiveNode = mix(primary, vec3(1), 0.22).mul(contour()).mul(slant.mul(0.5).add(0.8))
  return material
}
