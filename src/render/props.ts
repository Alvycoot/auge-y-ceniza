import { Color, type BufferGeometry, type Material } from 'three/webgpu'
import { int, mix } from 'three/tsl'
import bandos from '../data/bandos.json'
import { createRng } from '../sim/random.ts'
import { RESOURCES, Suelo, type MapType, type ResourceId } from '../sim/map/types.ts'
import type { Assets } from './assets.ts'
import { BORDER, type Landscape } from './landscape.ts'
import { createModels } from './models.ts'
import { createPropMaterial, createStoneMaterial } from './prop-material.ts'
import { Scatter, type Placement } from './scatter.ts'
import type { Ambience } from './terrain.ts'
import { colorList, rgb } from './tsl.ts'

interface TreeKind {
  model: string
  /** Tamaño mínimo y máximo. */
  scale: [number, number]
  /** Cuántas veces sale frente a las demás. */
  weight: number
}

/** Qué árboles crecen en cada tipo de mapa. */
const TREES: Record<MapType, TreeKind[]> = {
  llanura: [
    { model: 'roble_a', scale: [0.95, 1.3], weight: 5 },
    { model: 'roble_b', scale: [0.95, 1.25], weight: 4 },
    { model: 'chopo', scale: [0.95, 1.25], weight: 2 },
  ],
  bosque: [
    { model: 'roble_a', scale: [1.05, 1.45], weight: 4 },
    { model: 'roble_b', scale: [1.05, 1.4], weight: 4 },
    { model: 'tree_single_B', scale: [2.2, 3], weight: 5 },
    { model: 'chopo', scale: [1, 1.3], weight: 1 },
  ],
  desierto: [
    { model: 'palmera_a', scale: [0.95, 1.3], weight: 5 },
    { model: 'palmera_b', scale: [0.85, 1.2], weight: 5 },
    { model: 'mata', scale: [1.1, 1.5], weight: 1 },
  ],
  paso: [
    { model: 'tree_single_B', scale: [2, 2.9], weight: 6 },
    { model: 'tree_single_A', scale: [2, 2.8], weight: 4 },
    { model: 'roble_a', scale: [0.85, 1.1], weight: 1 },
  ],
}

export interface Props {
  scatter: Scatter
  dispose(): void
}

let ownModels: Map<string, BufferGeometry> | null = null

/** Planta el mapa: árboles, minas, ruinas, campamentos y vegetación menuda. */
export function createProps(land: Landscape, assets: Assets, ambience: Ambience, options: { relief: boolean; detail: number }): Props {
  ownModels ??= createModels()
  const model = (name: string) => {
    const found = ownModels!.get(name) ?? assets.models.get(name)
    if (!found) throw new Error(`Falta el modelo ${name}`)
    return found
  }
  const { map } = land
  const scatter = new Scatter(land.total, land.maxHeight)
  const rng = createRng(`${map.report.fingerprint}/adornos`)

  const leafDark = rgb(ambience.hojas[0]!)
  const leafLight = rgb(ambience.hojas[1]!)
  const grassDark = rgb(ambience.suelo.hierba[0]!)
  const grassLight = rgb(ambience.suelo.hierba[1]!)
  const rockDark = rgb(ambience.suelo.roca[0]!)
  const rockLight = rgb(ambience.suelo.roca[1]!)
  const players = colorList(bandos.colores)
  const stoneDark = rgb(new Color(ambience.suelo.roca[0]).lerp(new Color('#a59d8c'), 0.35))
  const stoneLight = rgb(new Color(ambience.suelo.roca[1]).lerp(new Color('#ddd2ba'), 0.55))

  const materials = {
    hojas: createPropMaterial({ name: 'Hojas', sway: 0.011, tint: (t) => mix(leafDark, leafLight, t) }),
    matas: createPropMaterial({ name: 'Matas', sway: 0.03, tint: (t) => mix(leafDark, leafLight, t.mul(0.8)) }),
    hierba: createPropMaterial({ name: 'Hierba', sway: 0.35, tint: (t) => mix(grassDark, grassLight, t).mul(1.12) }),
    rigido: createPropMaterial({ name: 'Rígido', roughness: 0.85 }),
    piedra: createPropMaterial({ name: 'Piedra', roughness: 0.92, tint: (t) => mix(rockDark, rockLight, t) }),
    oro: createPropMaterial({ name: 'Oro', roughness: 0.34, metalness: 0.75 }),
    tela: createPropMaterial({ name: 'Tela', sway: 0.0035, roughness: 0.8, tint: (t) => players(int(t.add(0.5))) }),
    fuego: createPropMaterial({ name: 'Fuego', glow: 2.6, sway: 0.1 }),
    sillares: createStoneMaterial(assets, stoneDark, stoneLight, options.relief),
  }

  const layers = new Map<string, { material: Material; castShadow: boolean; list: Placement[] }>()
  const put = (name: string, material: Material, p: Omit<Placement, 'y'> & { sink?: number }, castShadow = true) => {
    let layer = layers.get(name)
    if (!layer) layers.set(name, (layer = { material, castShadow, list: [] }))
    layer.list.push({ ...p, y: land.heightAt(p.x, p.z) - (p.sink ?? 0) })
  }
  const spin = () => rng.range(0, Math.PI * 2)

  plantNodes()
  buildRuins()
  buildCamps()
  if (options.detail > 0) sowDetail(options.detail)

  for (const [name, { material, castShadow, list }] of layers) scatter.addLayer(model(name), material, list, { name, castShadow })
  return {
    scatter,
    dispose() {
      scatter.dispose()
      for (const material of Object.values(materials)) material.dispose()
    },
  }

  /** Repite cada objeto cercano al borde en el paisaje de fuera, como en un espejo. */
  function withMirrors(x: number, z: number, place: (x: number, z: number) => void) {
    const { size } = map
    const xs = [x]
    const zs = [z]
    if (x < BORDER) xs.push(-x)
    if (x > size - BORDER) xs.push(2 * size - x)
    if (z < BORDER) zs.push(-z)
    if (z > size - BORDER) zs.push(2 * size - z)
    for (const px of xs) for (const pz of zs) place(px, pz)
  }

  function plantNodes() {
    const kinds = TREES[map.settings.tipo]
    const bag = kinds.flatMap((kind) => Array.from({ length: kind.weight }, () => kind))
    const { nodes } = map
    for (let k = 0; k < nodes.count; k++) {
      const kind = RESOURCES[nodes.kind[k]!] as ResourceId
      const jitter = kind === 'madera' ? 0.27 : 0.08
      const x = nodes.x[k]! + 0.5 + rng.range(-jitter, jitter)
      const z = nodes.y[k]! + 0.5 + rng.range(-jitter, jitter)
      if (kind === 'madera') {
        const tree = bag[nodes.variant[k]! % bag.length]!
        const tint = rng.next()
        withMirrors(x, z, (px, pz) =>
          put(tree.model, tree.model === 'mata' ? materials.matas : materials.hojas, { x: px, z: pz, scale: rng.range(...tree.scale), turn: spin(), tint, stretch: rng.range(0.9, 1.14) }),
        )
      } else if (kind === 'comida') {
        put(map.settings.tipo === 'desierto' ? 'mata_higos' : 'mata_bayas', materials.matas, { x, z, scale: rng.range(1.2, 1.4), turn: spin(), tint: rng.range(0.2, 0.7), stretch: 1 })
      } else if (kind === 'oro') {
        const turn = spin()
        put('rock_single_C', materials.piedra, { x, z, scale: rng.range(3, 3.4), turn, tint: 0.35, stretch: 1.05, sink: 0.04 })
        put('oro', materials.oro, { x, z, scale: rng.range(0.95, 1.15), turn: spin(), tint: 0, stretch: 1, sink: 0.02 })
      } else {
        put('cantera', materials.rigido, { x, z, scale: rng.range(1.12, 1.3), turn: spin(), tint: 0, stretch: rng.range(0.9, 1.15), sink: 0.06 })
      }
    }
  }

  function buildRuins() {
    const { ruins } = map
    for (let k = 0; k < ruins.count; k++) {
      const x = ruins.x[k]! + 0.5
      const z = ruins.y[k]! + 0.5
      const height = ruins.height[k]!
      const quarter = rng.int(0, 3) * (Math.PI / 2)
      if (ruins.kind[k] === 1) put(height > 2 ? 'columna' : 'columna_rota', materials.sillares, { x, z, scale: 1, turn: quarter, tint: 0, stretch: 1, sink: 0.05 })
      else put(rng.next() < 0.5 ? 'muro_a' : 'muro_b', materials.sillares, { x, z, scale: 1, turn: quarter, tint: 0, stretch: 0.5 + height * 0.52, sink: 0.05 })
    }
  }

  function buildCamps() {
    for (const base of map.bases) {
      const cx = base.x + 0.5
      const cz = base.y + 0.5
      const at = (dx: number, dz: number, extra: Partial<Placement> & { scale: number }) => ({ x: cx + dx, z: cz + dz, turn: 0, tint: 0, stretch: 1, ...extra })
      put('estandarte', materials.tela, at(0, -0.9, { scale: 1.15, tint: base.jugador }))
      put('hoguera', materials.rigido, at(0, 1.1, { scale: 1.05, turn: spin() }))
      put('llama', materials.fuego, at(0, 1.1, { scale: 1.05, turn: spin() }), false)
      put('tent', materials.rigido, at(-2.5, -0.5, { scale: 3.9, turn: 1.15 }))
      put('tent', materials.rigido, at(2.6, -0.3, { scale: 3.9, turn: -1.05 }))
      put('tent', materials.rigido, at(-1.5, 3, { scale: 3.6, turn: 2.5 }))
      put('weaponrack', materials.rigido, at(1.9, 2.3, { scale: 4.2, turn: -0.6 }))
      put('barrel', materials.rigido, at(1.3, -2.1, { scale: 3, turn: spin() }))
      put('barrel', materials.rigido, at(1.85, -2.35, { scale: 3, turn: spin() }))
      put('crate_A_big', materials.rigido, at(-1.2, -2.3, { scale: 3, turn: 0.4 }))
      put('crate_B_small', materials.rigido, at(-1.75, -2.75, { scale: 3, turn: 1 }))
      put('resource_lumber', materials.rigido, at(3.3, 1.6, { scale: 2.4, turn: 0.5 }))
      put('sack', materials.rigido, at(-0.75, -2.75, { scale: 4, turn: spin() }))
    }
  }

  function reeds(x: number, z: number, count: number, turn: number) {
    for (let k = 0; k < count; k++) {
      // Reparto en espiral: juntos, pero sin pisarse.
      const angle = turn + k * 2.4
      const reach = 0.24 * Math.sqrt(k)
      const height = 1.9 + ((k * 5 + count) % 7) * 0.17
      withMirrors(x + Math.cos(angle) * reach, z + Math.sin(angle) * reach, (mx, mz) => {
        const ground = land.heightAt(mx, mz)
        if (ground < 0.06 && ground > -0.4) put(k % 3 ? 'waterplant_C' : 'waterplant_B', materials.matas, { x: mx, z: mz, scale: height, turn: angle * 3, tint: 0.35 + (k % 4) * 0.12, stretch: 1.1 }, false)
      })
    }
  }

  /** Vegetación y piedras que no estorban: solo adornan. */
  function sowDetail(amount: number) {
    const { size, ground, moisture, blocked } = map
    const desert = map.settings.tipo === 'desierto'
    const alpine = map.settings.tipo === 'paso'
    const petals = alpine ? ['flor_blanca', 'flor_malva'] : ['flor_blanca', 'flor_roja', 'flor_malva']
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = y * size + x
        const g = ground[i]!
        // Se consume siempre el mismo azar: cambiar la densidad no mueve lo que queda.
        const roll = rng.next()
        const pick = rng.next()
        const px = x + rng.next()
        const pz = y + rng.next()
        const turn = spin()
        const size1 = rng.next()
        if (roll > amount) continue
        if (map.bases.some((b) => (b.x - x) * (b.x - x) + (b.y - y) * (b.y - y) < 25)) continue
        const lush = moisture[i]! / 255
        const small = (name: string, material: Material, scale: number, tint: number, shadow = false, stretch = 1, sink = 0) =>
          withMirrors(px, pz, (mx, mz) => put(name, material, { x: mx, z: mz, scale, turn, tint, stretch, sink }, shadow))

        if (g === Suelo.Hierba || g === Suelo.HierbaSeca) {
          if (blocked[i]) continue
          if (pick < 0.3 + lush * 0.3) small('brizna', materials.hierba, 0.75 + size1 * 0.65, g === Suelo.HierbaSeca ? 1 : 0.35 + size1 * 0.6)
          else if (!desert && pick > 0.925) small(petals[Math.floor(size1 * 2.999) % petals.length]!, materials.hierba, 1 + size1 * 0.5, 0.5)
          else if (pick > 0.9) small('rock_single_A', materials.piedra, 0.8 + size1 * 1.1, size1, true)
          else if (pick > 0.885 && lush > 0.4) small('mata', materials.matas, 0.5 + size1 * 0.5, size1, true)
        } else if (g === Suelo.Arena) {
          if (blocked[i]) continue
          if (desert && pick > 0.99) small('cactus', materials.hojas, 0.9 + size1 * 0.7, 0.2 + size1 * 0.4, true)
          else if (desert && pick > 0.985) small('arbol_seco', materials.rigido, 0.8 + size1 * 0.6, 0, true)
          else if (pick > 0.955) small(size1 > 0.5 ? 'rock_single_A' : 'rock_single_B', materials.piedra, 0.8 + size1 * 1.3, size1, true)
          else if (pick < 0.05) small('brizna', materials.hierba, 0.7 + size1 * 0.5, 1)
        } else if (g === Suelo.Vado) {
          // Corros de juncos pegados a la orilla.
          if (pick < 0.055 && -land.heightAt(px, pz) < 0.14) reeds(px, pz, 4 + Math.floor(size1 * 5), turn)
        } else if (g === Suelo.Agua) {
          const depth = -land.heightAt(px, pz)
          if (!desert && pick < 0.09 && depth < 1.1) small(size1 > 0.5 ? 'waterlily_A' : 'waterlily_B', materials.hojas, 2.6 + size1 * 1.4, 0.4 + size1 * 0.5, false, 1, -depth - 0.015)
        } else if (g === Suelo.Roca || g === Suelo.Nieve) {
          if (pick > 0.915) small((['rock_single_B', 'rock_single_D', 'rock_single_E'] as const)[Math.floor(turn * 7) % 3]!, materials.piedra, 1.3 + size1 * size1 * 3.6, turn / 6.3, true, 1, 0.08)
        } else if (g === Suelo.Tierra && !blocked[i]) {
          if (pick > 0.93) small('rock_single_A', materials.piedra, 0.7 + size1 * 0.8, size1, true)
          else if (pick < 0.12) small('brizna', materials.hierba, 0.6 + size1 * 0.4, 0.8)
        }
      }
    }
  }
}
