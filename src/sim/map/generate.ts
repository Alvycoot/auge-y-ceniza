import { createNoise2D } from 'simplex-noise'
import mapas from '../../data/mapas.json' with { type: 'json' }
import { distanceTo, STEP, UNREACHED, walkDistance, widenObstacles } from '../grid.ts'
import { clamp, lerp, smoothstep } from '../maths.ts'
import { createRng } from '../random.ts'
import { fingerprint } from './fingerprint.ts'
import { buildRelief, fbm, flattenBases, placeBases, settleWater, tileHeight, tileSlope, type MapTypeConfig, type Stream } from './relief.ts'
import { measureBases, placeForests, placeResources, thinPath, type Draft } from './resources.ts'
import { placeRuins } from './ruins.ts'
import { normalizeSettings } from './settings.ts'
import { Bloqueo, BLOQUEO_TERRENO, RESOURCES, Suelo, type Discard, type GameMap, type MapSettings } from './types.ts'

/** Intentos con terreno natural antes de abrir un camino a la fuerza. */
const NATURAL_ATTEMPTS = 20
const RESCUE_ATTEMPTS = 6

/** Profundidad a partir de la cual el agua ya no se puede cruzar andando. */
export const FORD_DEPTH = 0.35
/** Desnivel dentro de una casilla a partir del cual es un cortado. */
export const CLIFF_SLOPE = 0.85
const SNOW_LINE = 6.2

/** Reparto mínimo aceptable entre la base más pobre y la más rica. */
export const MIN_BALANCE = { comida: 0.8, madera: 0.7, oro: 0.8, piedra: 0.8 } as const

/**
 * Genera un mapa. Los mismos ajustes dan siempre el mismo mapa.
 *
 * Si el resultado no vale (bases incomunicadas o recursos mal repartidos) se
 * descarta y se prueba con la siguiente variante de la misma semilla.
 */
export function generateMap(input: MapSettings): GameMap {
  const settings = normalizeSettings(input)
  const discarded: Discard[] = []
  for (let attempt = 1; attempt <= NATURAL_ATTEMPTS + RESCUE_ATTEMPTS; attempt++) {
    const result = tryMap(settings, attempt, attempt > NATURAL_ATTEMPTS)
    if (typeof result !== 'string') {
      result.report.discarded = discarded
      return result
    }
    discarded.push(result)
  }
  throw new Error(`No se pudo generar un mapa válido con la semilla «${settings.semilla}».`)
}

function tryMap(settings: MapSettings, attempt: number, rescue: boolean): GameMap | Discard {
  const type: MapTypeConfig = mapas.tipos[settings.tipo]
  const size = mapas.tamanos[settings.tamano].casillas
  // Agua, bosques y riqueza no entran en la semilla: al mover un control el
  // mapa conserva su forma y solo cambia lo que se ha pedido.
  const stream: Stream = (label) => createRng(`${settings.semilla}/${settings.tipo}/${attempt}/${label}`)

  const bases = placeBases(size, settings.jugadores, stream('bases'))
  const heights = buildRelief(size, bases, type, stream)
  const hasWater = settleWater(heights, size, bases, (settings.agua / 100) * type.aguaMaxima)
  flattenBases(heights, size, bases)

  const tiles = bases.map((b) => b.y * size + b.x)
  let blocked = blockTerrain(heights, size)
  if (!connected(blocked, size, tiles)) {
    if (!rescue) return 'terreno'
    carvePaths(heights, size, tiles)
    flattenBases(heights, size, bases)
    blocked = blockTerrain(heights, size)
    if (!connected(blocked, size, tiles)) return 'terreno'
  }

  // Islotes y cimas a los que no se puede llegar: nadie los usará.
  const reach = walkDistance(blocked, size, [tiles[0]!])
  for (let i = 0; i < blocked.length; i++) {
    if (!blocked[i] && reach[i] === UNREACHED) blocked[i] = Bloqueo.Aislada
  }

  const { ground, moisture } = paintGround(heights, size, type, settings, stream)
  const draft: Draft = { size, bases, heights, ground, moisture, blocked, reserved: new Uint8Array(size * size), nodes: [], ruins: [] }

  if (!placeResources(draft, settings, stream)) return 'sitio'
  placeRuins(draft, stream('ruinas'))
  placeForests(draft, settings, type, stream)

  if (!connected(blocked, size, tiles)) {
    if (!rescue) return 'bosque'
    thinPath(draft, tiles)
    if (!connected(blocked, size, tiles)) return 'bosque'
  }

  const measured = measureBases(draft)
  if (!measured) return 'reparto'
  for (const r of RESOURCES) if (measured.balance[r] < MIN_BALANCE[r]) return 'reparto'

  return assemble(draft, settings, attempt, hasWater, measured)
}

function blockTerrain(heights: Float32Array, size: number): Uint8Array {
  const blocked = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let reason = 0
      if (tileHeight(heights, size, x, y) < -FORD_DEPTH) reason |= Bloqueo.Agua
      if (tileSlope(heights, size, x, y) > CLIFF_SLOPE) reason |= Bloqueo.Pendiente
      blocked[y * size + x] = reason
    }
  }
  return blocked
}

/** ¿Puede un grupo, y no solo una unidad, ir andando de una base a todas las demás? */
export function connected(blocked: Uint8Array, size: number, tiles: readonly number[]): boolean {
  const dist = walkDistance(widenObstacles(blocked, size), size, [tiles[0]!])
  return tiles.every((t) => dist[t] !== UNREACHED)
}

/** Último recurso: abre un camino llano entre bases vecinas. */
function carvePaths(heights: Float32Array, size: number, tiles: number[]): void {
  const n = size + 1
  for (let k = 0; k < tiles.length - 1; k++) {
    const from = tiles[k]!
    const to = tiles[k + 1]!
    const ax = from % size
    const ay = (from - ax) / size
    const bx = to % size
    const by = (to - bx) / size
    const steps = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) * 1.5)
    for (let s = 0; s <= steps; s++) {
      const px = lerp(ax, bx, s / steps)
      const py = lerp(ay, by, s / steps)
      for (let y = Math.max(0, Math.floor(py) - 8); y <= Math.min(size, py + 8); y++) {
        for (let x = Math.max(0, Math.floor(px) - 8); x <= Math.min(size, px + 8); x++) {
          const d = Math.sqrt((x - px) * (x - px) + (y - py) * (y - py))
          const i = y * n + x
          const target = clamp(heights[i]!, 0.7, 1.3)
          heights[i] = lerp(target, heights[i]!, smoothstep(3.5, 8, d))
        }
      }
    }
  }
}

function paintGround(heights: Float32Array, size: number, type: MapTypeConfig, settings: MapSettings, stream: Stream) {
  const wet = createNoise2D(stream('humedad').next)
  const patch = createNoise2D(stream('calvas').next)
  const water = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) if (tileHeight(heights, size, x, y) < 0) water[y * size + x] = 1
  }
  const shore = distanceTo(water, size, 24)
  const ground = new Uint8Array(size * size)
  const moisture = new Uint8Array(size * size)
  const desert = settings.tipo === 'desierto'
  const alpine = settings.tipo === 'paso'

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const h = tileHeight(heights, size, x, y)
      const slope = tileSlope(heights, size, x, y)
      const near = shore[i]! / 7
      const m = clamp(type.humedad + fbm(wet, x / 34, y / 34, 3) * 0.36 + 0.42 / (1 + near * near), 0, 1)
      moisture[i] = Math.round(m * 255)

      const bare = fbm(patch, x / 13, y / 13, 2)
      let kind: number
      if (h < -FORD_DEPTH) kind = Suelo.Agua
      else if (h < 0) kind = Suelo.Vado
      else if (slope > CLIFF_SLOPE) kind = Suelo.Roca
      else if (alpine && h > SNOW_LINE + bare) kind = Suelo.Nieve
      else if (alpine && h > 4 + bare) kind = Suelo.Roca
      else if (shore[i]! <= 1 && h < 0.45) kind = Suelo.Arena
      else if (desert) kind = m > 0.6 ? Suelo.Hierba : m > 0.48 ? Suelo.HierbaSeca : Suelo.Arena
      else if (bare > 0.52) kind = Suelo.Tierra
      else kind = m < 0.36 ? Suelo.HierbaSeca : Suelo.Hierba
      ground[i] = kind
    }
  }
  return { ground, moisture }
}

function assemble(
  draft: Draft,
  settings: MapSettings,
  attempt: number,
  hasWater: boolean,
  measured: NonNullable<ReturnType<typeof measureBases>>,
): GameMap {
  const { size, bases, heights, ground, moisture, blocked, nodes, ruins } = draft
  const count = nodes.length
  const map: GameMap = {
    settings,
    size,
    heights,
    ground,
    moisture,
    blocked,
    hasWater,
    bases,
    nodes: {
      count,
      x: Uint16Array.from(nodes, (n) => n.x),
      y: Uint16Array.from(nodes, (n) => n.y),
      kind: Uint8Array.from(nodes, (n) => RESOURCES.indexOf(n.kind)),
      amount: Uint16Array.from(nodes, (n) => n.amount),
      variant: Uint8Array.from(nodes, (n) => n.variant),
    },
    ruins: {
      count: ruins.length,
      x: Uint16Array.from(ruins, (r) => r.x),
      y: Uint16Array.from(ruins, (r) => r.y),
      kind: Uint8Array.from(ruins, (r) => r.kind),
      height: Uint8Array.from(ruins, (r) => r.height),
    },
    report: {
      attempts: attempt,
      discarded: [],
      fingerprint: '',
      waterPercent: 0,
      forestPercent: 0,
      baseDistance: baseDistances(blocked, size, bases.map((b) => b.y * size + b.x)),
      bases: measured.bases,
      balance: measured.balance,
    },
  }

  const area = size * size
  let water = 0
  for (const g of ground) if (g >= Suelo.Vado) water++
  let trees = 0
  for (const n of nodes) if (n.kind === 'madera') trees++
  map.report.waterPercent = Math.round((water / area) * 100)
  map.report.forestPercent = Math.round((trees / area) * 100)
  map.report.fingerprint = fingerprint(map)
  return map
}

function baseDistances(blocked: Uint8Array, size: number, tiles: number[]) {
  let min = Infinity
  let max = 0
  for (const from of tiles) {
    const dist = walkDistance(blocked, size, [from])
    // La vecina más cercana de cada base: lo que tardará en llegar el primer ataque.
    let nearest = Infinity
    for (const to of tiles) if (to !== from) nearest = Math.min(nearest, dist[to]!)
    min = Math.min(min, nearest)
    max = Math.max(max, nearest)
  }
  return { min: Math.round(min / STEP), max: Math.round(max / STEP) }
}

/** ¿El terreno por sí solo, sin contar árboles ni edificios, impide el paso? */
export const isTerrainBlocked = (flags: number) => (flags & BLOQUEO_TERRENO) !== 0
