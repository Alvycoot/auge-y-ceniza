import { FRONT, type Route, type Stop } from '../render/units/route.ts'
import type { Errand, Squad } from '../sim/chains.ts'

/** Radio del aro alrededor de un recurso. */
const AROUND = 0.72
/** Dos paradas a menos de esto son casi el mismo sitio: el número de la segunda se pone al lado. */
const APART = 1
/** Nada que dibujar. */
export const NOWHERE: Route = { starts: [], legs: [], stops: [], ways: [], count: 0 }

/**
 * El camino que se dibuja de unas unidades con órdenes en fila. Los grupos que se han ido
 * dividiendo comparten las paradas que les quedan, y cada una se pone una vez.
 *
 * `radiusOf` dice lo que ocupa un rival que se ve; de uno que no se ve, `null`: su señal se
 * queda donde se le vio al mandarlo. `wayOf` dice por dónde piensa ir quien explora por su cuenta.
 */
export function routeOf(squads: readonly Squad[], ids: readonly number[], radiusOf: (unit: number) => number | null, wayOf: (unit: number) => readonly { x: number; y: number }[] = () => []): Route {
  const chosen = new Set(ids)
  const stops = new Map<string, Stop>()
  const legs = new Map<string, Route['legs'][number]>()
  const starts: Route['starts'][number][] = []
  const ways: Route['ways'][number][] = []
  const tours = new Set<string>()
  for (const { doing, pending, chained, ids: all } of squads) {
    const members = all.filter((id) => chosen.has(id))
    if (doing.kind === 'explore') for (const unit of members) ways.push({ unit, points: wayOf(unit).map(({ x, y }) => ({ x, z: y })) })
    if (!chained) continue
    let last: { key: string; stop: Stop } | null = null
    for (const errand of [doing, ...pending]) {
      const key = `${errand.turn} ${errand.kind} ${errand.x} ${errand.y}`
      // Explorar no es ir a un sitio: la línea se corta ahí.
      if (errand.kind === 'explore') {
        tours.add(key)
        last = null
        continue
      }
      let stop = stops.get(key)
      if (!stop) stops.set(key, (stop = stopOf(errand, radiusOf, [...stops.values()])))
      if (last) legs.set(`${last.key} ${key}`, { from: last.stop, to: stop })
      else if (errand === doing) starts.push({ ids: members, to: stop })
      last = { key, stop }
    }
  }
  return { starts, legs: [...legs.values()], stops: [...stops.values()], ways: ways.filter(({ points }) => points.length > 0), count: stops.size + tours.size }
}

function stopOf(errand: Errand, radiusOf: (unit: number) => number | null, others: readonly Stop[]): Stop {
  const { kind, turn, x, y } = errand
  const foe = kind === 'assault' || kind === 'attack'
  const side = kind === 'attack' || kind === 'work' ? errand.side : 0
  const seen = kind === 'attack' && errand.foe > 0 ? radiusOf(errand.foe) : null
  const radius = side > 0 ? side / 2 : (seen ?? (kind === 'gather' ? AROUND : 0))
  const front = radius > 0 ? radius + FRONT : 0
  let shift = 0
  // Al ir y volver entre dos puntos, varias paradas caen en el mismo sitio.
  while (others.some((other) => other.shift === shift && Math.hypot(other.x - x, other.z + other.front - y - front) < APART)) shift++
  return { turn, x, z: y, radius, side, front, shift, unit: seen === null || kind !== 'attack' ? -1 : errand.foe, foe }
}
