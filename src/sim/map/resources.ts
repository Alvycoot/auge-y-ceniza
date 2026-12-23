import { createNoise2D } from 'simplex-noise'
import recursos from '../../data/recursos.json' with { type: 'json' }
import { descend, STEP, UNREACHED, walkDistance, widenObstacles } from '../grid.ts'
import { clamp, lerp } from '../maths.ts'
import type { Rng } from '../random.ts'
import { fbm, type MapTypeConfig, type Stream } from './relief.ts'
import { Bloqueo, RESOURCES, Suelo, type Base, type BaseReport, type MapSettings, type ResourceId } from './types.ts'

export interface NodeDraft {
  x: number
  y: number
  kind: ResourceId
  amount: number
  variant: number
  /** Base a la que se le asigna, o -1 si es de quien llegue antes. */
  owner: number
}

export interface RuinDraft {
  x: number
  y: number
  kind: number
  height: number
}

/** Mapa a medio hacer que se van pasando las fases del generador. */
export interface Draft {
  size: number
  bases: Base[]
  heights: Float32Array
  ground: Uint8Array
  moisture: Uint8Array
  blocked: Uint8Array
  /** Casillas libres que deben seguir libres: alrededor de minas y ruinas. */
  reserved: Uint8Array
  nodes: NodeDraft[]
  ruins: RuinDraft[]
}

interface Spot {
  x: number
  y: number
}

/** Margen con el borde del mapa. */
const EDGE = 4
/** Cuadrado libre alrededor de cada base, para el centro urbano y las primeras casas. */
export const BASE_CLEAR_RADIUS = 6
/** Radio en el que se cuentan los árboles de cada base. */
const WOOD_RADIUS = 22

const clearRadius = (tiles: number) => (tiles <= 6 ? 2 : 3)

/** ¿Está libre el cuadrado de radio `r` alrededor de una casilla? */
function hasRoom(draft: Draft, x: number, y: number, r: number): boolean {
  const { size, blocked, reserved, ground } = draft
  if (x - r < EDGE || y - r < EDGE || x + r >= size - EDGE || y + r >= size - EDGE) return false
  for (let ty = y - r; ty <= y + r; ty++) {
    for (let tx = x - r; tx <= x + r; tx++) {
      const i = ty * size + tx
      if (blocked[i] || reserved[i] || ground[i]! >= Suelo.Vado) return false
    }
  }
  return true
}

/** Busca el mejor sitio a cierta distancia andando. `extra` suma o resta interés. */
function chooseSpot(
  draft: Draft,
  rng: Rng,
  walk: Int32Array,
  target: number,
  tolerance: number,
  radius: number,
  extra: (x: number, y: number) => number,
): Spot | null {
  const { size } = draft
  let best = Infinity
  let spot: Spot | null = null
  for (let y = EDGE; y < size - EDGE; y++) {
    for (let x = EDGE; x < size - EDGE; x++) {
      const off = Math.abs(walk[y * size + x]! - target * STEP)
      if (off > tolerance * STEP || !hasRoom(draft, x, y, radius)) continue
      const score = off / STEP + extra(x, y) + rng.next() * 3
      if (score < best) {
        best = score
        spot = { x, y }
      }
    }
  }
  return spot
}

function addNode(draft: Draft, rng: Rng, x: number, y: number, kind: ResourceId, amount: number, owner = -1) {
  draft.nodes.push({ x, y, kind, amount, variant: rng.int(0, 255), owner })
  draft.blocked[y * draft.size + x] = kind === 'madera' ? Bloqueo.Arbol : Bloqueo.Recurso
}

/** Hace crecer una mancha de casillas desde un punto. Devuelve cuántas ha puesto. */
function growCluster(draft: Draft, rng: Rng, spot: Spot, kind: ResourceId, tiles: number, amount: number, owner = -1): number {
  const { size, blocked, reserved, ground } = draft
  const loose = kind === 'madera' ? 7 : 1.6
  const seen = new Set<number>([spot.y * size + spot.x])
  const frontier: Spot[] = [spot]
  const placed: Spot[] = []

  while (placed.length < tiles && frontier.length > 0) {
    let pick = 0
    let best = Infinity
    for (let k = 0; k < frontier.length; k++) {
      const f = frontier[k]!
      const d = (f.x - spot.x) * (f.x - spot.x) + (f.y - spot.y) * (f.y - spot.y) + rng.next() * loose
      if (d < best) {
        best = d
        pick = k
      }
    }
    const [tile] = frontier.splice(pick, 1)
    placed.push(tile!)
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = tile!.x + dx
      const y = tile!.y + dy
      const i = y * size + x
      if (x < EDGE || y < EDGE || x >= size - EDGE || y >= size - EDGE || seen.has(i)) continue
      seen.add(i)
      if (!blocked[i] && !reserved[i] && ground[i]! < Suelo.Vado) frontier.push({ x, y })
    }
  }

  for (const t of placed) addNode(draft, rng, t.x, t.y, kind, amount, owner)
  // Un pasillo alrededor para que los aldeanos puedan rodear la mina.
  if (kind !== 'madera') {
    for (const t of placed) {
      for (let y = t.y - 1; y <= t.y + 1; y++) for (let x = t.x - 1; x <= t.x + 1; x++) reserved[y * size + x] = 1
    }
  }
  return placed.length
}

/** Reserva un camino para que ni el bosque ni las ruinas lo corten. */
function keepOpen(draft: Draft, path: readonly number[], radius: number): void {
  const { size, reserved } = draft
  for (const i of path) {
    const px = i % size
    const py = (i - px) / size
    for (let y = Math.max(0, py - radius); y <= Math.min(size - 1, py + radius); y++) {
      for (let x = Math.max(0, px - radius); x <= Math.min(size - 1, px + radius); x++) {
        // Bordes redondeados: sin esquinas cuadradas en las curvas.
        if ((x - px) * (x - px) + (y - py) * (y - py) <= radius * radius + 1) reserved[y * size + x] = 1
      }
    }
  }
}

/** Coste desigual del terreno para que los caminos no salgan rectos. */
function wanderWeight(size: number, stream: Stream): Uint8Array {
  const wander = createNoise2D(stream('caminos').next)
  const weight = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) weight[y * size + x] = 1 + Math.floor((wander(x / 12, y / 12) * 0.5 + 0.5) * 3.99)
  }
  return weight
}

/** Traza un camino con curvas entre cada par de bases vecinas. */
function openRoads(draft: Draft, weight: Uint8Array): void {
  const { size, bases, blocked, ground } = draft
  const wide = widenObstacles(blocked, size)
  const pairs = bases.length === 2 ? 1 : bases.length
  for (let k = 0; k < pairs; k++) {
    const from = bases[k]!
    const to = bases[(k + 1) % bases.length]!
    const dist = walkDistance(wide, size, [to.y * size + to.x], weight)
    const path = descend(dist, size, from.y * size + from.x)
    keepOpen(draft, path, 2)
    // Donde había hierba queda la tierra pisada del camino.
    for (const i of path) for (const j of [i, i + 1, i + size]) if (ground[j]! <= Suelo.HierbaSeca) ground[j] = Suelo.Tierra
  }
}

const amountOf = (kind: ResourceId, settings: MapSettings) => {
  const normal = recursos.tipos[kind].porCasilla
  if (kind === 'madera') return normal
  return Math.round((normal * (0.6 + (0.8 * settings.riqueza) / 100)) / 5) * 5
}

/** Coloca lo que toda base necesita, sus expansiones y lo que se disputan. */
export function placeResources(draft: Draft, settings: MapSettings, stream: Stream): boolean {
  const { size, bases, blocked, reserved } = draft
  const rng = stream('recursos')
  for (const b of bases) {
    const r = BASE_CLEAR_RADIUS
    for (let y = b.y - r; y <= b.y + r; y++) for (let x = b.x - r; x <= b.x + r; x++) reserved[y * size + x] = 1
  }
  const walks = bases.map((b) => walkDistance(blocked, size, [b.y * size + b.x]))
  const weight = wanderWeight(size, stream)
  const trails = bases.map((b) => walkDistance(blocked, size, [b.y * size + b.x], weight))

  // 1. Recursos de inicio: los mismos y a la misma distancia para todos.
  const taken: Spot[][] = bases.map(() => [])
  const apart = (k: number) => (x: number, y: number) => {
    const b = bases[k]!
    const d = Math.sqrt((x - b.x) * (x - b.x) + (y - b.y) * (y - b.y))
    let cost = 0
    for (const t of taken[k]!) {
      const dot = ((x - b.x) * t.x + (y - b.y) * t.y) / d
      cost += Math.max(0, dot - 0.35) * 9
    }
    return cost
  }
  const remember = (k: number, spot: Spot) => {
    const b = bases[k]!
    const dx = spot.x - b.x
    const dy = spot.y - b.y
    const d = Math.sqrt(dx * dx + dy * dy)
    taken[k]!.push({ x: dx / d, y: dy / d })
  }

  for (const plan of recursos.inicio) {
    const kind = plan.recurso as ResourceId
    for (let k = 0; k < bases.length; k++) {
      const spot = chooseSpot(draft, rng, walks[k]!, plan.distancia, 3, clearRadius(plan.casillas), apart(k))
      if (!spot) return false
      if (growCluster(draft, rng, spot, kind, plan.casillas, amountOf(kind, settings), k) < plan.casillas) return false
      if (kind !== 'madera') keepOpen(draft, descend(trails[k]!, size, spot.y * size + spot.x), 1)
      remember(k, spot)
    }
  }

  // 2. Expansiones: o las tienen todas las bases o ninguna.
  for (const plan of recursos.expansion) {
    const kind = plan.recurso as ResourceId
    const spots = bases.map((_, k) =>
      chooseSpot(draft, rng, walks[k]!, plan.distancia, 5, 2, (x, y) => {
        const own = walks[k]![y * size + x]!
        for (let o = 0; o < walks.length; o++) if (o !== k && walks[o]![y * size + x]! < own * 1.4) return Infinity
        return apart(k)(x, y) * 0.4
      }),
    )
    if (!spots.every((s) => s !== null)) continue
    spots.forEach((spot, k) => {
      growCluster(draft, rng, spot!, kind, plan.casillas, amountOf(kind, settings), k)
      keepOpen(draft, descend(trails[k]!, size, spot!.y * size + spot!.x), 1)
      remember(k, spot!)
    })
  }

  // 3. Yacimientos disputados: en tierra de nadie, a la misma distancia de todos.
  const contested: Spot[] = []
  for (const kind of ['oro', 'piedra'] as const) {
    const plan = recursos.disputados[kind]
    const count = Math.round(lerp(plan.minimo, plan.maximo, settings.riqueza / 100))
    for (let c = 0; c < count; c++) {
      const spot = chooseContested(draft, rng, walks, contested)
      if (!spot) break
      growCluster(draft, rng, spot, kind, plan.casillas, amountOf(kind, settings))
      contested.push(spot)
    }
  }
  openRoads(draft, weight)
  return true
}

function chooseContested(draft: Draft, rng: Rng, walks: Int32Array[], others: Spot[]): Spot | null {
  const { size } = draft
  let best = Infinity
  let spot: Spot | null = null
  for (let y = EDGE; y < size - EDGE; y += 2) {
    for (let x = EDGE; x < size - EDGE; x += 2) {
      let min = UNREACHED
      let max = 0
      for (const walk of walks) {
        const d = walk[y * size + x]!
        min = Math.min(min, d)
        max = Math.max(max, d)
      }
      if (max === UNREACHED || min < 20 * STEP || max - min > 8 * STEP) continue
      if (others.some((o) => (o.x - x) * (o.x - x) + (o.y - y) * (o.y - y) < 144)) continue
      if (!hasRoom(draft, x, y, 2)) continue
      const score = (max - min) / STEP + rng.next() * 6
      if (score < best) {
        best = score
        spot = { x, y }
      }
    }
  }
  return spot
}

/** Planta los bosques y después iguala la madera que tiene cerca cada base. */
export function placeForests(draft: Draft, settings: MapSettings, type: MapTypeConfig, stream: Stream): void {
  const { size, bases, blocked, reserved, ground, moisture } = draft
  const rng = stream('bosque')
  const thick = createNoise2D(stream('espesura').next)
  const trails = createNoise2D(stream('senderos').next)
  const { maximo, escala, senderos } = type.bosques
  const thirsty = settings.tipo === 'desierto' ? 1.3 : 0.4
  const amount = amountOf('madera', settings)

  const density = new Float32Array(size * size).fill(-1)
  const sample: number[] = []
  for (let y = EDGE - 2; y < size - EDGE + 2; y++) {
    for (let x = EDGE - 2; x < size - EDGE + 2; x++) {
      const i = y * size + x
      const g = ground[i]!
      if (blocked[i] || reserved[i] || g >= Suelo.Roca) continue
      if (bases.some((b) => (x - b.x) * (x - b.x) + (y - b.y) * (y - b.y) < 121)) continue
      if (Math.abs(trails(x / 38, y / 38)) < senderos) continue
      const d = 0.5 + fbm(thick, x / escala, y / escala, 3) * 0.5 + (moisture[i]! / 255 - 0.5) * thirsty
      density[i] = Math.max(d, 0)
      sample.push(density[i]!)
    }
  }

  // Curva para que el punto medio del control ya dé un bosque con cuerpo.
  const empty = 1 - settings.bosques / 100
  const share = (1 - empty * empty) * maximo
  if (share > 0 && sample.length > 0) {
    const sorted = Float32Array.from(sample).sort()
    const threshold = sorted[clamp(Math.floor((1 - share) * sorted.length), 0, sorted.length - 1)]!
    for (let i = 0; i < density.length; i++) {
      if (density[i]! < 0) continue
      const depth = density[i]! - threshold
      // Bosque espeso por dentro y deshilachado en los bordes; algún árbol suelto fuera.
      const chance = depth >= 0 ? Math.min(0.6 + depth * 3.5, 0.97) : 0.006 * (share / maximo)
      if (rng.next() < chance) addNode(draft, rng, i % size, Math.floor(i / size), 'madera', amount)
    }
  }
  balanceWood(draft, rng, amount)
}

function treesNear(draft: Draft, base: Base): number[] {
  const found: number[] = []
  draft.nodes.forEach((n, k) => {
    if (n.kind !== 'madera') return
    if ((n.x - base.x) * (n.x - base.x) + (n.y - base.y) * (n.y - base.y) <= WOOD_RADIUS * WOOD_RADIUS) found.push(k)
  })
  return found
}

function balanceWood(draft: Draft, rng: Rng, amount: number): void {
  const { size, bases, blocked } = draft
  const counts = bases.map((b) => treesNear(draft, b).length)
  const goal = Math.max(...counts) * 0.8

  bases.forEach((base, k) => {
    if (counts[k]! >= goal) return
    const walk = walkDistance(blocked, size, [base.y * size + base.x])
    for (let tries = 0; tries < 16 && counts[k]! < goal; tries++) {
      const spot = chooseSpot(draft, rng, walk, 16, 5, 1, (x, y) => {
        const d2 = (x - base.x) * (x - base.x) + (y - base.y) * (y - base.y)
        return d2 < 144 || d2 > 361 ? Infinity : 0
      })
      if (!spot) break
      counts[k]! += growCluster(draft, rng, spot, 'madera', Math.min(14, Math.ceil(goal - counts[k]!)), amount)
    }
  })

  // Si a alguna le sobra mucha, se aclara el bosque por su lado más alejado.
  const limit = Math.floor(Math.min(...counts) / 0.8)
  const doomed = new Set<number>()
  for (const base of bases) {
    const trees = treesNear(draft, base)
    if (trees.length <= limit) continue
    const far = (k: number) => {
      const n = draft.nodes[k]!
      return (n.x - base.x) * (n.x - base.x) + (n.y - base.y) * (n.y - base.y) + n.variant * 0.3
    }
    trees.sort((a, b) => far(b) - far(a) || a - b)
    for (const k of trees.slice(0, trees.length - limit)) doomed.add(k)
  }
  removeNodes(draft, (_, k) => doomed.has(k))
}

function removeNodes(draft: Draft, doomed: (node: NodeDraft, index: number) => boolean): void {
  draft.nodes = draft.nodes.filter((n, k) => {
    if (!doomed(n, k)) return true
    draft.blocked[n.y * draft.size + n.x] = 0
    return false
  })
}

/** Último recurso: tala un camino entre bases que el bosque ha dejado incomunicadas. */
export function thinPath(draft: Draft, tiles: number[]): void {
  const { size, blocked } = draft
  const solid = new Uint8Array(blocked.length)
  for (let i = 0; i < solid.length; i++) solid[i] = blocked[i]! & ~Bloqueo.Arbol ? 1 : 0
  const wide = widenObstacles(solid, size)
  const path: Spot[] = []
  for (let k = 0; k < tiles.length - 1; k++) {
    const walk = walkDistance(wide, size, [tiles[k + 1]!])
    for (const i of descend(walk, size, tiles[k]!)) path.push({ x: i % size, y: Math.floor(i / size) })
  }
  removeNodes(draft, (n) => n.kind === 'madera' && path.some((p) => Math.abs(p.x - n.x) <= 2 && Math.abs(p.y - n.y) <= 2))
}

const emptyTally = (): Record<ResourceId, number> => ({ comida: 0, madera: 0, oro: 0, piedra: 0 })

/**
 * Cuánto vale un recurso según lo lejos que quede: cerca cuenta entero y a 25
 * casillas, la mitad. Así un yacimiento a medio camino no decide el reparto.
 */
const worth = (tiles: number) => 1 / (1 + (tiles * tiles) / 625)

/**
 * Cuenta qué tiene cada base a mano y a qué distancia.
 * Devuelve `null` si a alguna le falta algo o le queda mucho más lejos que a otra.
 */
export function measureBases(draft: Draft): { bases: BaseReport[]; balance: Record<ResourceId, number> } | null {
  const { size, bases, blocked, nodes } = draft
  const walks = bases.map((b) => walkDistance(blocked, size, [b.y * size + b.x]))
  const reports: BaseReport[] = bases.map((b) => ({ jugador: b.jugador, cantidad: emptyTally(), distancia: emptyTally() }))
  const value = bases.map(emptyTally)

  bases.forEach((base, k) => {
    const walk = walks[k]!
    const report = reports[k]!
    for (const id of RESOURCES) report.distancia[id] = UNREACHED
    for (const n of nodes) {
      // Los recursos ocupan su casilla: se llega a ellos desde una vecina.
      let d = UNREACHED
      for (let y = n.y - 1; y <= n.y + 1; y++) for (let x = n.x - 1; x <= n.x + 1; x++) d = Math.min(d, walk[y * size + x]!)
      report.distancia[n.kind] = Math.min(report.distancia[n.kind], d)
      if (n.kind === 'madera') {
        // Los árboles de dentro del bosque no se alcanzan aún: vale la línea recta.
        const straight = Math.sqrt((n.x - base.x) * (n.x - base.x) + (n.y - base.y) * (n.y - base.y))
        if (straight <= WOOD_RADIUS) report.cantidad.madera += n.amount
        if (straight <= WOOD_RADIUS + 6) value[k]!.madera += n.amount * worth(straight)
      } else if (d !== UNREACHED) {
        if (n.owner === k) report.cantidad[n.kind] += n.amount
        value[k]![n.kind] += n.amount * worth(d / STEP)
      }
    }
  })

  const balance = emptyTally()
  for (const id of RESOURCES) {
    const steps = reports.map((report) => report.distancia[id])
    if (Math.max(...steps) === UNREACHED || Math.max(...steps) - Math.min(...steps) > 6 * STEP) return null
    const values = value.map((v) => v[id])
    balance[id] = Math.round((Math.min(...values) / Math.max(...values)) * 100) / 100
    for (const report of reports) report.distancia[id] = Math.round(report.distancia[id] / STEP)
  }
  return { bases: reports, balance }
}
