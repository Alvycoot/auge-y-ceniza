import { STEP_X, STEP_Y } from './paths/finder.ts'
import { NARROW, type WalkGrid } from './paths/walk-grid.ts'
import { UNIT_STATS } from './units.ts'

/** Hueco entre dos compañeros de fila. */
const GAP = 0.22
/** Cuánto más anchas que profundas son las formaciones. */
const SHAPE = 1.8
/** Desde este tamaño, un grupo no deja a nadie parado en los pasos estrechos. */
const CROWD = 12

export interface Member {
  id: number
  /** Posición en `UNIT_TYPES`. */
  type: number
  x: number
  y: number
}

export interface Spot {
  id: number
  x: number
  y: number
}

/** Sitio todavía sin dueño, en ejes de la formación: `front` crece hacia delante y `side`, hacia su derecha. */
interface Place {
  x: number
  y: number
  front: number
  side: number
}

/**
 * Reparte a un grupo alrededor de un punto: por filas, con la infantería delante y
 * los aldeanos detrás. Los sitios que caen en un árbol, en el agua o al otro lado
 * de un muro se cambian por casillas libres cercanas. Un grupo grande tampoco se planta
 * en los pasos estrechos, porque los taponaría, salvo que lo manden justo a uno.
 *
 * `goal` es la casilla del punto y tiene que estar libre. `taken` dice qué sitios ocupa
 * ya alguien que no está entre ellos, y `crowd`, cuántas van allí contando a las del grupo
 * que han salido antes.
 */
export function arrange(
  grid: WalkGrid,
  goal: number,
  target: { x: number; y: number },
  face: { x: number; y: number },
  members: readonly Member[],
  taken: (x: number, y: number, radius: number) => boolean = () => false,
  crowd = members.length,
): Spot[] {
  const { size } = grid
  const lines = splitByRank(members)
  let area = 0
  for (const { type } of members) area += spacing(type) * spacing(type)
  const width = Math.sqrt(area * SHAPE)
  let depth = 0
  for (const line of lines) depth += Math.ceil(line.length / columns(line, width)) * spacing(line[0]!.type)

  const reach = Math.sqrt(width * width + depth * depth) / 2
  const near = explore(grid, goal, reach * 1.5 + 4, crowd * 3 + 16)
  const used = new Crowd(target, reach + 12)
  const keepClear = crowd > CROWD && grid.width[goal]! >= NARROW
  const clear = (x: number, y: number) => !keepClear || grid.width[Math.floor(y) * size + Math.floor(x)]! >= NARROW
  const spots: Spot[] = []
  let front = depth / 2
  const pending: { line: Member[]; places: Place[]; missing: number; middle: number }[] = []

  for (const line of lines) {
    const { type } = line[0]!
    const gap = spacing(type)
    const radius = UNIT_STATS[type]!.radio
    const perRow = columns(line, width)
    const places: Place[] = []
    const start = front
    let missing = 0
    for (let first = 0; first < line.length; first += perRow) {
      const count = Math.min(perRow, line.length - first)
      const forward = front - gap / 2
      for (let c = 0; c < count; c++) {
        const side = (c - (count - 1) / 2) * gap
        const x = target.x + face.x * forward - face.y * side
        const y = target.y + face.y * forward + face.x * side
        const dx = x - target.x
        const dy = y - target.y
        const steps = x >= 0 && y >= 0 && x < size && y < size ? near.steps[Math.floor(y) * size + Math.floor(x)]! : 0
        // `steps` cuenta desde 1; 0 es que no se llega. Un rodeo largo significa que hay algo en medio.
        if (steps > 0 && steps <= Math.sqrt(dx * dx + dy * dy) * 1.5 + 3 && fits(grid, x, y, radius) && clear(x, y) && !taken(x, y, radius)) {
          places.push({ x, y, front: forward, side })
          used.add(x, y, radius)
        } else missing++
      }
      front -= gap
    }
    pending.push({ line, places, missing, middle: (start + front) / 2 })
  }

  for (const { line, places, missing, middle } of pending) {
    const radius = UNIT_STATS[line[0]!.type]!.radio
    let left = missing
    const spare = left > 0 ? cellsByLine(near.cells, size, target, face, middle) : []
    for (const strict of [true, false]) {
      for (let k = 0; k < spare.length && left > 0; k++) {
        const { x, y, front, side } = spare[k]!
        if (used.hits(x, y, radius) || (strict && (!clear(x, y) || taken(x, y, radius)))) continue
        places.push({ x, y, front, side })
        used.add(x, y, radius)
        left--
      }
    }
    // Sin sitio para todos: el resto se apretará junto al punto elegido.
    for (; left > 0; left--) places.push({ x: target.x, y: target.y, front: 0, side: 0 })
    assign(line, places, face, columns(line, width), spots)
  }
  return spots
}

/**
 * Las mismas casillas, de la más cercana a una fila a la más lejana. Adelantarse o
 * retrasarse cuenta el doble que abrirse hacia los lados: sin sitio detrás, los aldeanos
 * se van a los flancos en vez de acabar delante de los soldados.
 */
function cellsByLine(cells: readonly number[], size: number, target: { x: number; y: number }, face: { x: number; y: number }, middle: number): Place[] {
  return cells
    .map((cell) => {
      const x = (cell % size) + 0.5
      const y = Math.floor(cell / size) + 0.5
      const dx = x - target.x
      const dy = y - target.y
      const front = dx * face.x + dy * face.y
      const side = dy * face.x - dx * face.y
      return { cell, x, y, front, side, distance: 4 * (front - middle) * (front - middle) + side * side }
    })
    .sort((a, b) => a.distance - b.distance || a.cell - b.cell)
}

const spacing = (type: number) => 2 * UNIT_STATS[type]!.radio + GAP
const columns = (line: readonly Member[], width: number) => Math.max(1, Math.min(line.length, Math.round(width / spacing(line[0]!.type))))

/** Un grupo por tipo de unidad, en el orden en que se colocan de delante a atrás. */
function splitByRank(members: readonly Member[]): Member[][] {
  const lines = new Map<number, Member[]>()
  for (const member of members) {
    const line = lines.get(member.type)
    if (line) line.push(member)
    else lines.set(member.type, [member])
  }
  return [...lines.values()].sort((a, b) => UNIT_STATS[a[0]!.type]!.fila - UNIT_STATS[b[0]!.type]!.fila)
}

/** Da los sitios de delante a quien ya va delante, y los de la derecha a quien va por la derecha: así casi no se cruzan. */
function assign(line: Member[], places: Place[], face: { x: number; y: number }, perRow: number, out: Spot[]): void {
  const ahead = (m: Member) => m.x * face.x + m.y * face.y
  const right = (m: Member) => m.y * face.x - m.x * face.y
  const members = line.toSorted((a, b) => ahead(b) - ahead(a) || a.id - b.id)
  const free = places.map((place, order) => ({ ...place, order })).sort((a, b) => b.front - a.front || a.order - b.order)
  for (let first = 0; first < members.length; first += perRow) {
    const row = members.slice(first, first + perRow).sort((a, b) => right(a) - right(b) || a.id - b.id)
    const seats = free.slice(first, first + perRow).sort((a, b) => a.side - b.side || a.order - b.order)
    row.forEach(({ id }, k) => out.push({ id, x: seats[k]!.x, y: seats[k]!.y }))
  }
}

/** Casillas a las que se llega andando desde `from`, de cerca a lejos. Para en cuanto cubre la distancia y la cantidad pedidas. */
function explore({ size, blocked }: WalkGrid, from: number, reach: number, amount: number): { steps: Uint16Array; cells: number[] } {
  const steps = new Uint16Array(size * size)
  const cells = [from]
  steps[from] = 1
  for (let head = 0; head < cells.length; head++) {
    const i = cells[head]!
    if (steps[i]! > reach && cells.length >= amount) break
    const x = i % size
    const y = (i - x) / size
    for (let s = 0; s < 8; s++) {
      const nx = x + STEP_X[s]!
      const ny = y + STEP_Y[s]!
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue
      const j = ny * size + nx
      if (blocked[j] || steps[j]) continue
      if (s >= 4 && (blocked[y * size + nx] || blocked[ny * size + x])) continue
      steps[j] = steps[i]! + 1
      cells.push(j)
    }
  }
  return { steps, cells }
}

/** ¿Cabe alguien de ese grosor sin pisar un obstáculo ni salirse del mapa? */
export function fits({ size, blocked }: WalkGrid, x: number, y: number, radius: number): boolean {
  if (x < radius || y < radius || x > size - radius || y > size - radius) return false
  for (let ty = Math.floor(y - radius); ty <= Math.min(size - 1, y + radius); ty++) {
    for (let tx = Math.floor(x - radius); tx <= Math.min(size - 1, x + radius); tx++) {
      if (!blocked[ty * size + tx]) continue
      const dx = x - Math.max(tx, Math.min(tx + 1, x))
      const dy = y - Math.max(ty, Math.min(ty + 1, y))
      if (dx * dx + dy * dy < radius * radius) return false
    }
  }
  return true
}

/** Sitios ya repartidos, por casillas, para saber si uno nuevo choca con otro. */
class Crowd {
  private readonly cells = new Map<number, { x: number; y: number; radius: number }[]>()
  private readonly left: number
  private readonly top: number
  private readonly wide: number

  constructor(center: { x: number; y: number }, reach: number) {
    this.left = Math.floor(center.x - reach)
    this.top = Math.floor(center.y - reach)
    this.wide = Math.ceil(reach * 2) + 3
  }

  private key(x: number, y: number): number {
    return (Math.floor(y) - this.top) * this.wide + (Math.floor(x) - this.left)
  }

  add(x: number, y: number, radius: number): void {
    const key = this.key(x, y)
    const list = this.cells.get(key)
    if (list) list.push({ x, y, radius })
    else this.cells.set(key, [{ x, y, radius }])
  }

  hits(x: number, y: number, radius: number): boolean {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (const other of this.cells.get(this.key(x + dx, y + dy)) ?? []) {
          const gap = other.radius + radius + 0.04
          if ((other.x - x) * (other.x - x) + (other.y - y) * (other.y - y) < gap * gap) return true
        }
      }
    }
    return false
  }
}
