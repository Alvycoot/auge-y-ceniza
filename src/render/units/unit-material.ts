import { FrontSide, MeshStandardNodeMaterial, type DataTexture, type Node } from 'three/webgpu'
import { attribute, float, Fn, int, mix, select, texture, vec2, vec3, vec4, vertexIndex } from 'three/tsl'
import bandos from '../../data/bandos.json'
import pelajes from '../../data/pelajes.json'
import { colorList } from '../tsl.ts'

/**
 * Datos de cada copia:
 *  - `place`: x, altura, z e inclinación del suelo hacia delante.
 *  - `pose`: fila de la animación, fila de la anterior, cuánto pesa la anterior y bando.
 *  - `face`: hacia dónde mira (x, z), tamaño y un número al azar fijo.
 */
const place = () => attribute<'vec4'>('place', 'vec4')
const pose = () => attribute<'vec4'>('pose', 'vec4')
const face = () => attribute<'vec4'>('face', 'vec4')

/** Coloca cada vértice leyendo su posición de la textura de animaciones. */
function animate(frames: DataTexture) {
  const { width, height } = frames.image as { width: number; height: number }
  return Fn(() => {
    const column = float(vertexIndex).add(0.5).mul(1 / width).toVar()
    const at = (row: Node<'float'>) => texture(frames, vec2(column, row.add(0.5).mul(1 / height)), 0).xyz
    const now = pose()
    const p = mix(at(now.x), at(now.y), now.z).mul(face().z).toVar()
    const look = face()
    const ground = place()
    // En cuesta, los cascos de delante quedan más altos que los de atrás.
    p.y.addAssign(p.z.mul(ground.w))
    return vec3(p.x.mul(look.y).add(p.z.mul(look.x)), p.y, p.z.mul(look.y).sub(p.x.mul(look.x))).add(ground.xyz)
  })()
}

/** Material de las unidades: un solo dibujo para todos los bandos y pelajes. */
export function createUnitMaterial(name: string, frames: DataTexture): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial()
  material.name = `Unidad ${name}`
  material.positionNode = animate(frames)
  // Al modelo le faltan las caras que no se ven nunca, así que la sombra la dan las de fuera.
  material.shadowSide = FrontSide

  const teams = colorList(bandos.colores)
  const coats = colorList(pelajes)
  const paint = attribute<'vec4'>('paint', 'vec4')
  const kind = int(paint.w.mul(8).add(0.5)).toVar()
  const main = teams(int(pose().w.add(0.5)))
  const coat = coats(int(face().w.mul(pelajes.length)))
  const tint = select(kind.equal(1), main, select(kind.equal(2), main.mul(0.42), select(kind.equal(3), coat, vec3(1))))
  material.colorNode = vec4(paint.xyz.mul(2).mul(tint), 1)
  const metal = select(kind.equal(4), float(1), float(0))
  material.roughnessNode = mix(float(0.82), float(0.38), metal)
  material.metalnessNode = metal.mul(0.3)
  return material
}
