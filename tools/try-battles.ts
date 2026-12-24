/**
 * Enfrenta ejércitos que cuestan lo mismo y dice quién gana y cuánto le queda.
 *
 *     node tools/try-battles.ts [recursos por bando] [base | asedio | romanos | vikingos | egipcios]
 *
 * Sirve para equilibrar `unidades.json`: soldado gana a jinete, jinete a arquero y
 * arquero a soldado, siempre por un margen claro pero sin salir intacto. La unidad propia
 * de cada civilización tiene que ganar a algunas y perder con otras, como las demás.
 */
import { CIV_IDS, UNIQUE, type CivId } from '../src/sim/civs.ts'
import { BUILDINGS, type BuildingType } from '../src/sim/economy/rules.ts'
import type { GameMap } from '../src/sim/map/types.ts'
import { InstantPaths } from '../src/sim/paths/service.ts'
import { Simulation, TICKS } from '../src/sim/simulation.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../src/sim/units.ts'

const SIZE = 72
const budget = Number(process.argv[2] ?? 1200)
/** Sin segunda palabra se juega todo; con ella, solo esa parte: así se pueden lanzar varias a la vez. */
const only = process.argv[3]
const wants = (part: string) => !only || only === part

const flat = (): GameMap =>
  ({
    size: SIZE,
    blocked: new Uint8Array(SIZE * SIZE),
    ground: new Uint8Array(SIZE * SIZE),
    heights: new Float32Array((SIZE + 1) * (SIZE + 1)),
    bases: [{ jugador: 0, x: 0, y: 0 }, { jugador: 1, x: 0, y: 0 }],
    nodes: { count: 0, x: new Uint16Array(0), y: new Uint16Array(0), kind: new Uint8Array(0), amount: new Uint16Array(0) },
  }) as unknown as GameMap

type Army = Partial<Record<UnitType, number>>

const priceOf = (type: UnitType) => Object.values(UNIT_STATS[UNIT_TYPES.indexOf(type)]!.coste).reduce((a, b) => a + b, 0)
/** Reparte el dinero entre los tipos según su peso, sin pasarse ni quedarse corto por más de media unidad. */
function recruit(share: Army, money: number): UnitType[] {
  const kinds = (Object.entries(share) as [UnitType, number][]).map(([type, part]) => ({ type, part, price: priceOf(type), count: 0 }))
  for (let spent = 0; ; ) {
    const next = kinds.reduce((a, b) => ((b.count * b.price) / b.part < (a.count * a.price) / a.part ? b : a))
    if (spent + next.price / 2 > money) return kinds.flatMap(({ type, count }) => Array.from({ length: count }, () => type))
    next.count++
    spent += next.price
  }
}

/** Valor de lo que queda en pie: cada unidad cuenta según la vida que conserva. */
function worth(sim: Simulation, player: number): number {
  const { Unit, Health } = sim.units.data
  let sum = 0
  for (const id of sim.units.all) if (Unit.player[id] === player) sum += (priceOf(UNIT_TYPES[Unit.type[id]!]!) * Health.now[id]!) / UNIT_STATS[Unit.type[id]!]!.vida
  return sum
}

interface Outcome {
  left: number
  right: number
  seconds: number
}

type Civs = readonly [CivId | null, CivId | null]
const NOBODY: Civs = [null, null]

/** Dos ejércitos avanzan uno contra otro. Con `hold`, el segundo espera quieto. `gap` negativo los cambia de lado. */
function fight(a: Army, b: Army, gap: number, hold: boolean, civs: Civs): Outcome {
  const sim = new Simulation(flat(), (grid) => new InstantPaths(grid), { civs })
  const mid = SIZE / 2
  const way = Math.sign(gap)
  const left = sim.spawn(0, recruit(a, budget), mid - gap / 2, mid, { x: way, y: 0 })
  const right = sim.spawn(1, recruit(b, budget), mid + gap / 2, mid, { x: -way, y: 0 })
  const start = [worth(sim, 0), worth(sim, 1)]
  sim.order({ kind: 'assault', player: 0, units: left, x: mid + gap / 2, y: mid })
  if (!hold) sim.order({ kind: 'assault', player: 1, units: right, x: mid - gap / 2, y: mid })
  while (sim.tick < 180 * TICKS) {
    sim.step()
    if (sim.tick % 20 === 0 && (worth(sim, 0) === 0 || worth(sim, 1) === 0)) break
  }
  return { left: worth(sim, 0) / start[0]!, right: worth(sim, 1) / start[1]!, seconds: sim.tick / TICKS }
}

/** Cada batalla se repite desde varias distancias y desde los dos lados: una sola depende mucho de la suerte. */
const GAPS = [14, 16, 18, 20, 22].flatMap((gap) => [gap, -gap])
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
const percent = (value: number) => `${Math.round(value * 100)} %`

function report(name: string, a: Army, b: Army, { hold = false, civs = NOBODY }: { hold?: boolean; civs?: Civs } = {}): void {
  const results = GAPS.map((gap) => fight(a, b, gap, hold, civs))
  const wins = results.filter(({ left, right }) => left > right).length
  console.log(`${name.padEnd(46)} gana la primera ${String(wins).padStart(2)}/${GAPS.length}   le queda ${percent(mean(results.map(({ left }) => left))).padStart(5)} frente a ${percent(mean(results.map(({ right }) => right))).padStart(5)}   ${Math.round(mean(results.map(({ seconds }) => seconds)))} s`)
}

console.log(`Con ${budget} recursos por bando\n`)
const kinds: UnitType[] = ['soldado', 'jinete', 'arquero', 'catapulta']
const mixed: Army = { soldado: 2, arquero: 1, jinete: 1 }
if (wants('base')) {
  for (const [i, a] of kinds.entries()) for (const b of kinds.slice(i + 1)) report(`${a} contra ${b}`, { [a]: 1 }, { [b]: 1 })
  console.log()
  for (const kind of kinds) report(`mezcla contra ${kind}`, mixed, { [kind]: 1 })
  report('mezcla contra mezcla quieta', mixed, mixed, { hold: true })
  report('soldados y catapultas contra arqueros', { soldado: 2, catapulta: 1 }, { arquero: 1 })
  report('soldados y catapultas contra jinetes', { soldado: 2, catapulta: 1 }, { jinete: 1 })
}
/** La tropa corriente a la que se parece cada una: en las mezclas ocupa la mitad de su sitio. */
const LIKE: Partial<Record<UnitType, UnitType>> = { legionario: 'soldado', berserker: 'soldado', carro: 'arquero' }
for (const civ of CIV_IDS.filter(wants)) {
  const own = UNIQUE[civ]
  const like = LIKE[own]!
  console.log(`\n${civ}`)
  for (const kind of kinds) report(`${own} contra ${kind}`, { [own]: 1 }, { [kind]: 1 }, { civs: [civ, null] })
  for (const other of CIV_IDS) if (other !== civ) report(`${own} contra ${UNIQUE[other]}`, { [own]: 1 }, { [UNIQUE[other]]: 1 }, { civs: [civ, other] })
  report(`${own} contra mezcla`, { [own]: 1 }, mixed, { civs: [civ, null] })
  report(`mezcla con ${own} contra mezcla`, { ...mixed, [like]: mixed[like]! / 2, [own]: mixed[like]! / 2 }, mixed, { civs: [civ, null] })
  report(`mezcla de los ${civ} contra mezcla`, mixed, mixed, { civs: [civ, null] })
}

/** Segundos que tarda un ejército en derribar un edificio, y lo que pierde. */
function siege(army: Army, type: BuildingType): string {
  const sim = new Simulation(flat(), (grid) => new InstantPaths(grid))
  const target = sim.found(type, 1, 50, SIZE / 2)
  // Otro centro lejos, para que no se acabe la partida ni caiga todo a la vez.
  sim.found('centro', 1, 66, 6)
  const units = sim.spawn(0, recruit(army, budget), 34, SIZE / 2, { x: 1, y: 0 })
  const start = worth(sim, 0)
  sim.order({ kind: 'attack', player: 0, units, foe: -target })
  while (sim.economy.buildings.get(target) && sim.tick < 400 * TICKS && worth(sim, 0) > 0) sim.step()
  return sim.economy.buildings.get(target) ? `aguanta con ${percent(sim.economy.buildings.get(target)!.health / BUILDINGS[type].vida)}` : `cae en ${Math.round(sim.tick / TICKS)} s; al que ataca le queda ${percent(worth(sim, 0) / start)}`
}

console.log()
if (wants('asedio')) for (const type of ['casa', 'torre', 'cuartel', 'centro'] as const) for (const kind of [...kinds, ...Object.values(UNIQUE)]) console.log(`${`${kind} contra ${type}`.padEnd(46)} ${siege({ [kind]: 1 }, type)}`)
