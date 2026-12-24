import { GPUTimer, Vector2 } from 'three/webgpu'
import { loadAssets } from '../render/assets.ts'
import { QUALITY_LEVELS, qualityOf, type Quality } from '../render/quality.ts'
import { View } from '../render/view.ts'
import mapas from '../data/mapas.json'
import tropas from '../data/tropas.json'
import { isWalkable, VILLAGER, type BuildingType } from '../sim/economy/rules.ts'
import { normalizeSettings } from '../sim/map/settings.ts'
import { RESOURCES, type GameMap, type MapSettings } from '../sim/map/types.ts'
import { InstantPaths } from '../sim/paths/service.ts'
import { UNIT_STATS } from '../sim/units.ts'
import { MapClient } from './map-client.ts'
import { composeArmy, Match } from './match.ts'
import { PLAYER, type Side } from './sides.ts'

/** Unidades en pantalla que fija el encargo. */
export const UNITS = 500
const WIDTH = 1920
const HEIGHT = 1080
/** Fotogramas seguidos por lote, y lotes de los que se toma el valor central. */
const BATCH = 48
const BATCHES = 5
/** Fotogramas entre dos órdenes: el ejército va y viene sin llegar a pararse. */
const TURN = 150
/** Fotogramas entre dos curas, en las batallas. */
const HEAL = 30
/** Los edificios de una base grande, y cuántos quedan en obras. */
const TOWN: Partial<Record<BuildingType, number>> = { almacen: 3, molino: 2, cuartel: 2, galeria: 1, establo: 1, taller: 1, cultivo: 12, casa: 18 }
const SITES = 4
/** Siempre los mismos bandos, para poder comparar medidas. */
const SIDES = (['romanos', 'vikingos', 'egipcios', 'romanos'] as const).map((civ, k): Side => ({ civ, primary: ['#c9302c', '#2f62d6', '#17b3ad', '#8ccf3e'][k]!, secondary: '#edbd2e' }))

export interface Sample {
  grupo: string
  prueba: string
  /** Imágenes por segundo sin el tope de la pantalla. */
  fps: number
  /** Milisegundos por fotograma: total, y lo que gastan el procesador y la gráfica. */
  ms: number
  procesador: number
  grafica: number | null
  llamadas: number
  triangulos: number
}

export interface Report {
  equipo: string
  resolucion: string
  unidades: number
  /** Milisegundos de cada paso de simulación con todas las unidades en marcha, y con todas peleando. */
  paso: number
  pasoPelea: number
  muestras: Sample[]
}

interface Step {
  grupo: string
  prueba: string
  quality: Quality
  /** Unidades en marcha. */
  count: number
  /** Distancia de la cámara. */
  distance: number
  map: MapSettings
  /** Con una base entera y sus aldeanos trabajando. */
  town?: boolean
  /** Peleando, mitad contra mitad. */
  battle?: boolean
  /** A la orilla de un lago. */
  shore?: boolean
}

const median = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1]!
const round = (value: number, digits = 2) => Number(value.toFixed(digits))

/**
 * Mide el juego con 500 unidades elegidas y en marcha: simulación y dibujo. Dibuja por
 * lotes y espera a que la gráfica termine, así que el resultado no depende de los
 * hercios de la pantalla. Con `only` solo se hacen las pruebas que lleven ese texto.
 */
export async function runBenchmark(canvas: HTMLCanvasElement, only: string, onProgress: (done: number, total: number) => void): Promise<Report> {
  const view = await View.create(canvas, await loadAssets(), qualityOf('media'))
  view.setFixedSize(new Vector2(WIDTH, HEIGHT))
  const device = (view.renderer.backend as unknown as { device?: GPUDevice }).device
  if (!device) throw new Error('Para medir hace falta WebGPU')
  const finish = () => device.queue.onSubmittedWorkDone()

  const client = new MapClient()
  let spot = { x: 0, z: 0 }
  let match: Match | null = null
  let clock = 0
  let shown: MapSettings | null = null
  /** Las que pelean de cada bando, o ninguna si solo se anda. */
  let sides: number[][] = []
  const prepare = async ({ quality, count, map, town, battle, shore }: Step) => {
    if (map !== shown) {
      const generated = await client.generate(map)
      view.setMap(generated!.map)
      const base = generated!.map.bases[0]!
      spot = shore ? lakeOf(generated!.map) : { x: base.x + 0.5, z: base.y + 0.5 }
      shown = map
    }
    view.setQuality(quality)
    match = view.stage = new Match(view.landscape!.map, (grid) => new InstantPaths(grid), { sides: SIDES.slice(0, map.jugadores), army: shore ? 0 : battle ? count / 2 : count })
    if (shore) match.simulation.spawn(PLAYER, composeArmy(count, tropas.ejercito), spot.x, spot.z)
    if (town) settle(match)
    const mine = match.units.all.filter(match.isMine)
    sides = battle ? [mine, match.simulation.spawn(1, composeArmy(count / 2, tropas.ejercito), spot.x + 14, spot.z + 7)] : []
    match.selection.set(town ? match.army : mine)
    clock = 0
  }
  const command = () => {
    if (sides.length === 0) {
      if (clock % TURN === 0) match!.move(spot.x + (clock % (2 * TURN) === 0 ? 8 : -8), spot.z + 6)
      return
    }
    if (clock % TURN === 0) for (const [player, units] of sides.entries()) match!.simulation.order({ kind: 'assault', player, units, x: spot.x + 7, y: spot.z + 7 })
    if (clock % HEAL === 0) heal(match!)
  }
  const frame = () => {
    command()
    clock++
    match!.advance(1 / 60)
    view.render(1 / 60)
  }

  const all: Step[] = []
  const forest = normalizeSettings({ semilla: 'medida', tipo: 'bosque', tamano: 'mediano', jugadores: 2 })
  const names = { baja: 'Baja', media: 'Media', alta: 'Alta' }
  for (const level of QUALITY_LEVELS) {
    for (const [name, distance] of [['cámara de juego', 40], ['lejos', 96], ['cerca', 16]] as const) {
      all.push({ grupo: `Calidad ${names[level].toLowerCase()}`, prueba: name, quality: qualityOf(level), count: UNITS, distance, map: forest })
    }
  }
  const media = qualityOf('media')
  const variants: [string, Partial<Quality>, number][] = [
    ['todo puesto', {}, UNITS],
    ['sin sombras', { sombras: 0 }, UNITS],
    ['sin sombra en los rincones', { oclusion: false }, UNITS],
    ['sin relieve ni brillo', { relieve: false }, UNITS],
    ['sin resplandor', { resplandor: false }, UNITS],
    ['sin contorno', { contorno: false }, UNITS],
    ['sin luz a través de las hojas', { hojas: false }, UNITS],
    ['sin suavizar bordes', { suavizado: false }, UNITS],
    ['sin hierba ni flores', { detalle: 0 }, UNITS],
    ['sin las 500 unidades', {}, 0],
  ]
  for (const [prueba, change, count] of variants) {
    all.push({ grupo: 'Efectos, en calidad media', prueba, quality: { ...media, ...change }, count, distance: 40, map: forest })
  }
  for (const count of [100, 250, 1000]) {
    all.push({ grupo: 'Más y menos unidades, en calidad media', prueba: `${count} unidades`, quality: media, count, distance: 40, map: forest })
  }
  for (const [prueba, distance] of [['cámara de juego', 40], ['lejos', 96], ['cerca', 16]] as const) {
    all.push({ grupo: 'Con una base entera, en calidad media', prueba, quality: media, count: UNITS, distance, map: forest, town: true })
  }
  for (const [prueba, distance] of [['cámara de juego', 40], ['lejos', 96], ['cerca', 16]] as const) {
    all.push({ grupo: 'En plena batalla, 250 contra 250, en calidad media', prueba, quality: media, count: UNITS, distance, map: forest, battle: true })
  }
  const lake = normalizeSettings({ semilla: 'medida', tipo: 'llanura', tamano: 'mediano', jugadores: 2, agua: 75 })
  const alta = qualityOf('alta')
  const waters: [string, Quality][] = [
    ['media', media],
    ['media, sin luces en el fondo', { ...media, fondo: false }],
    ['media, con reflejos', { ...media, reflejos: true }],
    ['alta', alta],
    ['alta, sin reflejos', { ...alta, reflejos: false }],
    ['alta, sin niebla', { ...alta, niebla: false }],
    ['alta, sin reflejos ni niebla', { ...alta, reflejos: false, niebla: false }],
  ]
  for (const [prueba, quality] of waters) all.push({ grupo: 'A la orilla de un lago', prueba, quality, count: UNITS, distance: 40, map: lake, shore: true })
  for (const tipo of ['llanura', 'bosque', 'desierto', 'paso'] as const) {
    const map = normalizeSettings({ semilla: 'medida', tipo, tamano: 'grande', jugadores: 4 })
    all.push({ grupo: 'Mapas grandes desde lejos, en calidad media', prueba: mapas.tipos[tipo].nombre, quality: media, count: UNITS, distance: 96, map })
  }

  const steps = all.filter(({ grupo, prueba }) => `${grupo}, ${prueba}`.toLowerCase().includes(only.toLowerCase()))
  if (steps.length === 0) throw new Error(`No hay ninguna prueba con «${only}»`)

  const samples: Sample[] = []
  const timer = new GPUTimer(view.renderer)
  let built = ''
  let pasoPelea = 0
  for (const [k, step] of steps.entries()) {
    onProgress(k, steps.length)
    // Un respiro para que la página pueda pintar el avance.
    await new Promise((resolve) => setTimeout(resolve, 30))
    const key = JSON.stringify([step.quality, step.count, step.map, step.town, step.battle])
    if (key !== built) await prepare(step)
    built = key
    view.rig!.lookAt(spot.x, spot.z, step.distance, true)
    // Los primeros fotogramas preparan los programas de la gráfica y no cuentan.
    for (let i = 0; i < (k === 0 ? 240 : 40); i++) frame()
    const { drawCalls, triangles } = view.renderer.info.render
    await finish()

    const total: number[] = []
    const cpu: number[] = []
    for (let b = 0; b < BATCHES; b++) {
      const start = performance.now()
      for (let i = 0; i < BATCH; i++) frame()
      cpu.push((performance.now() - start) / BATCH)
      await finish()
      total.push((performance.now() - start) / BATCH)
    }
    const gpu: number[] = []
    for (let i = 0; i < 15; i++) {
      timer.begin()
      frame()
      const pending = timer.end()
      // El motor entrega los tiempos al empezar el fotograma siguiente.
      view.renderer.updateFrame(0)
      const result = await pending
      if (result) gpu.push(result.delta)
    }
    const ms = median(total)
    samples.push({
      grupo: step.grupo,
      prueba: step.prueba,
      fps: Math.round(1000 / ms),
      ms: round(ms),
      procesador: round(median(cpu)),
      grafica: gpu.length > 0 ? round(median(gpu)) : null,
      llamadas: drawCalls,
      triangulos: triangles,
    })
    if (step.battle) pasoPelea = round(timeSteps(match!, 200, (k) => k % 10 === 0 && heal(match!)), 3)
  }
  onProgress(steps.length, steps.length)
  match!.move(match!.simulation.map.size / 2, match!.simulation.map.size / 2)
  const paso = round(timeSteps(match!, 200), 3)
  client.dispose()
  view.dispose()
  const info = device.adapterInfo
  return { equipo: [info.vendor, info.architecture].filter(Boolean).join(' ') || 'desconocido', resolucion: `${WIDTH} × ${HEIGHT}`, unidades: UNITS, paso, pasoPelea, muestras: samples }
}

/** El punto más hondo cerca de la primera base: ahí la cámara tiene el agua en medio. */
function lakeOf({ size, heights, bases }: GameMap): { x: number; z: number } {
  const { x, y } = bases[0]!
  let best = { x, z: y, worth: -Infinity }
  for (let j = 0; j <= size; j++) {
    for (let i = 0; i <= size; i++) {
      const worth = -heights[j * (size + 1) + i]! * 12 - Math.hypot(i - x, j - y)
      if (heights[j * (size + 1) + i]! < -0.4 && worth > best.worth) best = { x: i, z: j, worth }
    }
  }
  return best
}

/** Levanta una base entera alrededor del centro urbano, con obras a medias, y pone a cada aldeano a trabajar. */
function settle(match: Match): void {
  const { economy, simulation, units, nodes } = match
  const { x, y } = match.base!
  /** El hueco más cercano al centro urbano. */
  const room = (type: BuildingType): [number, number] => {
    for (let r = 4; r < 40; r++) {
      for (let i = -r; i < r; i++) {
        for (const [dx, dy] of [[i, -r], [r, i], [-i, r], [-r, -i]] as const) if (economy.site(PLAYER, type, x + dx, y + dy).problem === null) return [x + dx, y + dy]
      }
    }
    throw new Error(`No hay sitio para ${type}`)
  }
  for (const [type, count] of Object.entries(TOWN) as [BuildingType, number][]) for (let k = 0; k < count; k++) economy.found(type, PLAYER, ...room(type))

  const villagers = units.all.filter((id) => match.isMine(id) && units.data.Unit.type[id] === VILLAGER)
  match.me.stock.fill(1000)
  for (const id of villagers.splice(0, SITES)) {
    const [tx, ty] = room('casa')
    simulation.order({ kind: 'build', player: PLAYER, units: [id], type: 'casa', x: tx, y: ty, later: false })
    // La obra tiene que ocupar su sitio antes de buscar el de la siguiente.
    simulation.step()
  }
  for (const { id, type, player } of match.buildings.all) {
    if (player === PLAYER && isWalkable(type)) simulation.order({ kind: 'work', player: PLAYER, units: villagers.splice(0, 1), building: id })
  }
  const far = (node: number) => (nodes.x[node]! - x) ** 2 + (nodes.y[node]! - y) ** 2
  const nearest = RESOURCES.map((_, kind) => Array.from({ length: nodes.count }, (__, node) => node).filter((node) => nodes.kind[node] === kind).reduce((a, b) => (far(b) < far(a) ? b : a)))
  for (const [k, id] of villagers.entries()) simulation.order({ kind: 'gather', player: PLAYER, units: [id], node: nearest[k % nearest.length]! })
}

/** Cura a todos y arregla los edificios: así la batalla no se acaba y pelean siempre las mismas. */
function heal({ units, economy }: Match): void {
  const { Health, Unit } = units.data
  for (const id of units.all) Health.now[id] = UNIT_STATS[Unit.type[id]!]!.vida
  for (const building of economy.buildings.all) building.health = building.strength
}

/** Media de milisegundos por paso. */
function timeSteps({ simulation }: Match, count: number, each: (k: number) => void = () => {}): number {
  const start = performance.now()
  for (let k = 0; k < count; k++) {
    each(k)
    simulation.step()
  }
  return (performance.now() - start) / count
}
