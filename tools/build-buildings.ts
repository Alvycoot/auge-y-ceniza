/**
 * Prepara los edificios de cada civilización: los monta por código, con algunos adornos de
 * KayKit, quita lo que no se ve y saca niveles de detalle.
 *
 *   node tools/build-buildings.ts <carpeta de trabajo>
 *
 * La carpeta guarda los originales y puede estar fuera del proyecto. Solo se publica el
 * resultado, `public/assets/edificios.bin`.
 */
import { writeFile } from 'node:fs/promises'
import { Matrix4, Vector3 } from 'three/webgpu'
import type { BuildingFile, BuildingModel } from '../src/render/buildings/building-file.ts'
import { packLists } from '../src/render/lists.ts'
import { STYLES } from './buildings/designs.ts'
import { Kit, type Soup } from './buildings/kit.ts'
import { buildModel, dropHidden, type Vertex } from './units/mesh.ts'

const work = process.argv[2]
if (!work) throw new Error('Falta la carpeta de trabajo')
/** Triángulos que puede tener un edificio de cerca, y de lejos y en las sombras. */
const [NEAR, FAR] = [4200, 1900]
/** Lo que se queda de lejos en los que ya son sencillos. */
const LESS = 0.6

const kit = await Kit.open(work)

/**
 * Aparta las telas y las hojas: láminas sin grueso, con dos caras que se dan la espalda.
 * Si se simplifican, desaparecen a trozos.
 */
function splitSheets(soup: Vertex[]): { sheets: Vertex[]; rest: Vertex[] } {
  const spot = ({ p }: Vertex) => `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`
  const faces = Array.from({ length: soup.length / 3 }, (_, t) => {
    const [a, b, c] = [soup[t * 3]!, soup[t * 3 + 1]!, soup[t * 3 + 2]!]
    const normal = new Vector3().subVectors(b.p, a.p).cross(new Vector3().subVectors(c.p, a.p)).normalize()
    const edges = [[a, b], [b, c], [c, a]].map(([p, q]) => [spot(p!), spot(q!)].toSorted().join('|'))
    return { corners: [a, b, c], normal, edges }
  })
  const around = new Map<string, Vector3[]>()
  for (const { normal, edges } of faces) for (const edge of edges) around.set(edge, [...(around.get(edge) ?? []), normal])
  const thin = faces.map(({ normal, edges }) => edges.some((edge) => around.get(edge)!.some((other) => other.dot(normal) < -0.9)))
  const pick = (which: boolean) => faces.flatMap(({ corners }, t) => (thin[t] === which ? corners : []))
  return { sheets: pick(true), rest: pick(false) }
}

async function finish(name: string, soup: Soup): Promise<BuildingModel> {
  const visible = dropHidden(soup.map(({ p, color, team }) => ({ p, w: [[0, 1]], color, kind: team * 8 })), [[new Matrix4()]])
  const { sheets, rest } = splitSheets(visible)
  const cloth = sheets.length / 3
  const [body, far] = [rest.length / 3, Math.min(FAR - cloth, Math.round((rest.length / 3) * LESS))]
  const groups = [{ part: 0, soup: rest, targets: [Math.min(NEAR - cloth, body), far] }, { part: 0, soup: sheets, targets: [cloth, cloth] }]
  const { position, paint, index, levels } = await buildModel('', [], groups.filter(({ soup: { length } }) => length))
  console.log(`${name}: ${soup.length / 3} triángulos, ${visible.length / 3} a la vista, ${cloth} de tela → ${levels.map((l) => l.count / 3).join(' / ')} con ${position.length / 3} vértices`)
  return { position, paint, index, levels }
}

const file: BuildingFile = { models: {}, hubs: {}, fires: {} }
for (const [civ, { designs, fan, fires }] of Object.entries(STYLES)) {
  for (const [type, design] of Object.entries(designs)) {
    const name = `${type}_${civ}`
    file.models[name] = await finish(name, await design(kit))
    if (fires[type]) file.fires[name] = fires[type]
  }
  file.models[`aspas_${civ}`] = await finish(`aspas_${civ}`, fan.soup)
  file.hubs[`molino_${civ}`] = fan.hub.toArray()
}

const bytes = packLists(file)
await writeFile('public/assets/edificios.bin', bytes)
console.log('edificios.bin', (bytes.length / 1024).toFixed(0), 'KB')
