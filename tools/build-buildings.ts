/**
 * Prepara los edificios: monta piezas de KayKit con otras hechas por código, quita lo que
 * no se ve y saca niveles de detalle.
 *
 *   node tools/build-buildings.ts <carpeta de trabajo>
 *
 * La carpeta guarda los originales y puede estar fuera del proyecto. Solo se publica el
 * resultado, `public/assets/edificios.bin`.
 */
import { writeFile } from 'node:fs/promises'
import { Matrix4 } from 'three/webgpu'
import type { BuildingFile, BuildingModel } from '../src/render/buildings/building-file.ts'
import { packLists } from '../src/render/lists.ts'
import * as designs from './buildings/designs.ts'
import { Kit, type Soup } from './buildings/kit.ts'
import { buildModel, dropHidden } from './units/mesh.ts'

const work = process.argv[2]
if (!work) throw new Error('Falta la carpeta de trabajo')
/** Triángulos de cada nivel de detalle: de cerca, y de lejos y para las sombras. */
const LEVELS = [4200, 1900]

const kit = await Kit.open(work)

async function finish(name: string, soup: Soup, targets = LEVELS): Promise<BuildingModel> {
  const visible = dropHidden(soup.map(({ p, color, team }) => ({ p, w: [[0, 1]], color, kind: team * 8 })), [[new Matrix4()]])
  const { position, paint, index, levels } = await buildModel('', [], [{ part: 0, soup: visible, targets }])
  console.log(`${name}: ${soup.length / 3} triángulos, ${visible.length / 3} a la vista → ${levels.map((l) => l.count / 3).join(' / ')} con ${position.length / 3} vértices`)
  return { position, paint, index, levels }
}

const { aspas, FIRES, ...buildings } = designs
const models: BuildingFile['models'] = {}
for (const [name, design] of Object.entries(buildings)) models[name] = await finish(name, await design(kit))
const { soup, hub } = await aspas(kit)
models.aspas = await finish('aspas', soup, [600, 200])

const file = packLists({ models, hub: hub.toArray(), fires: FIRES } satisfies BuildingFile)
await writeFile('public/assets/edificios.bin', file)
console.log('edificios.bin', (file.length / 1024).toFixed(0), 'KB')
