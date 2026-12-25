import { plotsAround } from '../sim/ai/plots.ts'
import { seatOf, type Building } from '../sim/economy/buildings.ts'
import type { BuildingType } from '../sim/economy/rules.ts'
import { generateMap } from '../sim/map/generate.ts'
import { normalizeSettings } from '../sim/map/settings.ts'
import { RESOURCES } from '../sim/map/types.ts'
import { InstantPaths } from '../sim/paths/service.ts'
import { TICKS } from '../sim/ticks.ts'
import { Match } from './match.ts'
import { cardOf, type Saves } from './saves.ts'
import { PLAYER, resolveSides } from './sides.ts'

/** Hacia dónde mira la cámara, en casillas desde el centro de la base, y desde qué distancia. */
interface Look {
  dx: number
  dy: number
  distance: number
}

/**
 * Partidas preparadas para probar un cambio sin tener que jugar hasta llegar a él. Solo las hay
 * en desarrollo: al abrir el juego con `?prueba=cuarteles` queda una guardada, lista en «Continuar».
 */
const TRIALS: Record<string, (match: Match) => Look | void> = {
  /** Cinco cuarteles juntos y otro que queda fuera de la imagen, dos galerías, casas y recursos de sobra. */
  cuarteles(match) {
    match.me.age = 1
    match.me.stock.fill(4000)
    for (const [dx, dy] of [[-12, 8], [-6, 9], [0, 9], [6, 9], [12, 8]]) put(match, 'cuartel', dx!, dy!)
    for (const [dx, dy] of [[-13, 0], [13, 0]]) put(match, 'galeria', dx!, dy!)
    for (let dx = -12; dx <= 12; dx += 4) put(match, 'casa', dx, -9)
    for (const dx of [21, 30]) put(match, 'torre', dx, 3)
    put(match, 'cuartel', 36, 3)
  },
  /** Aldeanos en cada tarea, con la carga a medias, y tropas de todas las clases, algunas heridas y con unos rivales delante. */
  ficha(match) {
    match.me.age = 2
    match.me.stock.fill(1500)
    const { x, y } = match.base!
    const { Health } = match.units.data
    for (const dx of [-6, 3]) put(match, 'cultivo', dx, 0)
    put(match, 'almacen', 7, -6)
    put(match, 'molino', -9, -4)
    for (const dx of [-8, -4, 4, 8]) put(match, 'casa', dx, -11)
    const people = [...match.units.all.filter(isHand(match)), ...match.simulation.spawn(PLAYER, Array(8).fill('aldeano'), x, y + 6)]
    /** Quién va a cada recurso: dos a cada uno, y tres a la madera. */
    for (const kind of [...RESOURCES.keys(), ...RESOURCES.keys(), 1]) send(match, people.pop()!, kind)
    for (const field of [...match.economy.buildings.all].filter(({ type }) => type === 'cultivo')) {
      match.selection.set([people.pop()!])
      match.command({ kind: 'building', id: field.id }, field.x + 1.5, field.y + 1.5)
    }
    match.selection.set([people.pop()!])
    const site = gapFor(match, 'taller', 8, 6)
    match.build('taller', site.x, site.y, false)
    const troops = match.simulation.spawn(PLAYER, ['soldado', 'soldado', 'soldado', 'soldado', 'legionario', 'legionario', 'jinete', 'jinete', 'arquero', 'arquero', 'arquero', 'catapulta'], x, y + 12)
    for (const [k, left] of [[0, 41], [1, 22], [4, 30], [6, 60], [8, 9]]) Health.now[troops[k!]!] = left!
    match.selection.set([])
    for (let k = 0; k < 22 * TICKS; k++) match.advance(1 / TICKS)
    match.simulation.spawn(1, ['berserker', 'berserker', 'arquero', 'arquero'], x - 11, y + 13)
  },
  /** Aldeanos parados, un ejército y, al este, tres casas rivales: para dar unas órdenes detrás de otras. */
  cadena(match) {
    match.me.age = 1
    match.me.stock.fill(2500)
    const { x, y } = match.base!
    for (const dx of [-9, -5, 5]) put(match, 'casa', dx, -8)
    put(match, 'cuartel', -9, 5)
    // Desde la torre se ven las casas, pero no llegan sus flechas.
    put(match, 'torre', 17, 6)
    match.simulation.spawn(PLAYER, Array(3).fill('aldeano'), x + 2, y + 7)
    match.simulation.spawn(PLAYER, [...Array(8).fill('soldado'), ...Array(5).fill('arquero'), ...Array(3).fill('jinete')], x + 8, y + 9)
    for (const [dx, dy] of [[25, 0], [28, 7], [23, 14]]) match.economy.found('casa', 1, x + dx!, y + dy!)
    return { dx: 13, dy: 9, distance: 60 }
  },
  /** Un centro urbano con dos cultivos justos a cada lado, y sitio y aldeanos para acabar de rodearlo o levantar otro centro. */
  centro(match) {
    match.me.age = 2
    match.me.stock.fill(2500)
    const seat = seatOf(match.base!)
    const people = match.units.all.filter(isHand(match))
    for (const { x, y } of plotsAround(seat)) {
      if (y < seat.y || y >= seat.y + seat.side) continue
      const field = match.economy.found('cultivo', PLAYER, x, y)
      match.selection.set([people.pop()!])
      match.command({ kind: 'building', id: field.id }, x + 1.5, y + 1.5)
    }
    match.selection.set([])
    for (const dx of [-13, -9, 9, 13]) put(match, 'casa', dx, -9)
    match.simulation.spawn(PLAYER, Array(10).fill('aldeano'), match.base!.x, match.base!.y + 9)
    return { dx: 0, dy: -1, distance: 50 }
  },
  /** El explorador, algo de tropa para compararlo y, para ver cómo los rodea si explora solo, tres torres rivales al este y un grupo de tropas delante de la otra base. */
  explorador(match) {
    match.me.age = 1
    match.me.stock.fill(2500)
    const { x, y } = match.base!
    for (const dx of [-9, -5, 5]) put(match, 'casa', dx, -8)
    match.simulation.spawn(PLAYER, ['soldado', 'soldado', 'arquero', 'arquero', 'jinete', 'jinete'], x - 6, y + 8)
    for (const [dx, dy] of [[27, 1], [31, 6], [27, 11]]) match.economy.found('torre', 1, x + dx!, y + dy!)
    const other = match.simulation.map.bases[1]!
    match.simulation.spawn(1, ['soldado', 'soldado', 'soldado', 'soldado', 'arquero', 'arquero', 'arquero', 'jinete'], other.x - 9, other.y - 6)
    return { dx: 3, dy: 1, distance: 50 }
  },
  /** Tres torres propias y una rival, con arqueros para compararlas y unos rivales a tiro: para leer las cifras de lo que dispara y verlo disparar. */
  torres(match) {
    match.me.age = 1
    match.me.stock.fill(2500)
    const { x, y } = match.base!
    for (const dx of [-9, -5, 5]) put(match, 'casa', dx, -8)
    const towers = [-5, 2, 9].map((dy) => put(match, 'torre', 13, dy))
    match.simulation.spawn(PLAYER, ['arquero', 'arquero', 'arquero', 'soldado', 'soldado'], x + 3, y + 8)
    match.economy.found('torre', 1, x + 24, y + 2)
    const raiders = match.simulation.spawn(1, Array(8).fill('soldado'), x + 21, y + 6)
    match.simulation.order({ kind: 'attack', player: 1, units: raiders, foe: -towers[2]!.id })
    return { dx: 11, dy: 4, distance: 48 }
  },
}

/** ¿Es un aldeano de quien juega? */
const isHand = (match: Match) => (id: number) => match.isMine(id) && match.isVillager(id)

/** Manda a un aldeano al recurso de esa clase que tenga más cerca. */
function send(match: Match, id: number, kind: number): void {
  const { nodes } = match
  const { x, y } = match.base!
  let best = -1
  let least = Infinity
  for (const node of nodes.kind.keys()) {
    const far = Math.hypot(nodes.x[node]! - x, nodes.y[node]! - y)
    if (nodes.kind[node] !== kind || !nodes.has(node) || far >= least) continue
    best = node
    least = far
  }
  match.selection.set([id])
  match.command({ kind: 'node', id: best }, nodes.x[best]!, nodes.y[best]!)
}

/** El hueco para un edificio más cercano a un punto, en casillas desde el centro de la base. */
function gapFor(match: Match, type: BuildingType, dx: number, dy: number): { x: number; y: number } {
  const [cx, cy] = [Math.round(match.base!.x + dx), Math.round(match.base!.y + dy)]
  for (let r = 0; r < 12; r++) {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) if (Math.max(Math.abs(x - cx), Math.abs(y - cy)) === r && !match.economy.site(PLAYER, type, x, y).problem) return { x, y }
    }
  }
  throw new Error(`No hay sitio para: ${type}`)
}

/** Levanta ahí un edificio. */
function put(match: Match, type: BuildingType, dx: number, dy: number): Building {
  const { x, y } = gapFor(match, type, dx, dy)
  const building = match.economy.found(type, PLAYER, x, y)
  // Cada edificio deja ver un poco más allá: sin eso no se podría poner el siguiente.
  match.advance(1 / TICKS)
  return building
}

/** Prepara una de esas partidas y la guarda. ¿Existía? */
export async function prepareTrial(saves: Saves, name: string): Promise<boolean> {
  const trial = Object.hasOwn(TRIALS, name) && TRIALS[name]
  if (!trial) return false
  const map = generateMap(normalizeSettings({ semilla: 'prueba', tipo: 'llanura', tamano: 'mediano', jugadores: 2 }))
  const free = { primary: null, secondary: null }
  const sides = resolveSides([{ civ: 'romanos', ...free }, { civ: 'vikingos', ...free }], 2, 'prueba')
  const match = new Match(map, (grid) => new InstantPaths(grid), { sides, difficulty: 'facil' })
  const { dx, dy, distance } = trial(match) ?? { dx: 0, dy: 5, distance: 52 }
  while (match.tick < TICKS) match.advance(1 / TICKS)
  const { x, y } = match.base!
  await saves.keep({ ...cardOf(match), id: `prueba-${name}`, auto: false, photo: null }, { match: match.save(), camera: { x: x + dx, z: y + dy, distance } })
  return true
}
