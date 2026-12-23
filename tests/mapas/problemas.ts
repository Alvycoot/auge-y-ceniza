import { STEP, UNREACHED, walkDistance } from '../../src/sim/grid.ts'
import { connected, FORD_DEPTH, isTerrainBlocked, MIN_BALANCE } from '../../src/sim/map/generate.ts'
import { tileHeight } from '../../src/sim/map/relief.ts'
import { BASE_CLEAR_RADIUS } from '../../src/sim/map/resources.ts'
import { Bloqueo, RESOURCES, Suelo, type GameMap } from '../../src/sim/map/types.ts'

/** Devuelve la lista de problemas de un mapa; vacía si es jugable. */
export function problemsOf(map: GameMap): string[] {
  const bad: string[] = []
  const { size, bases, blocked, ground, heights, nodes, ruins, report } = map
  const tiles = bases.map((b) => b.y * size + b.x)

  if (heights.length !== (size + 1) * (size + 1) || !heights.every(Number.isFinite)) bad.push('alturas incorrectas')
  if (bases.length !== map.settings.jugadores) bad.push('faltan bases')
  if (!connected(blocked, size, tiles)) bad.push('bases incomunicadas')

  for (const b of bases) {
    for (let y = b.y - BASE_CLEAR_RADIUS; y <= b.y + BASE_CLEAR_RADIUS; y++) {
      for (let x = b.x - BASE_CLEAR_RADIUS; x <= b.x + BASE_CLEAR_RADIUS; x++) {
        if (blocked[y * size + x]) bad.push(`base ${b.jugador} con obstáculos`)
        if (ground[y * size + x]! >= Suelo.Vado) bad.push(`base ${b.jugador} con agua`)
      }
    }
  }

  // Todo lo que el terreno deja pisar tiene que ser alcanzable.
  const land = Uint8Array.from(blocked, (f) => (isTerrainBlocked(f) ? 1 : 0))
  const reach = walkDistance(land, size, [tiles[0]!])
  if (reach.some((d, i) => !land[i] && d === UNREACHED)) bad.push('zona pisable aislada')

  const used = new Set<number>()
  for (let k = 0; k < nodes.count; k++) {
    const i = nodes.y[k]! * size + nodes.x[k]!
    if (used.has(i)) bad.push('dos recursos en la misma casilla')
    used.add(i)
    if (ground[i]! >= Suelo.Vado || tileHeight(heights, size, nodes.x[k]!, nodes.y[k]!) < -FORD_DEPTH) bad.push('recurso en el agua')
    const flag = RESOURCES[nodes.kind[k]!] === 'madera' ? Bloqueo.Arbol : Bloqueo.Recurso
    if (blocked[i] !== flag) bad.push('recurso sin marcar en la rejilla')
    if (nodes.amount[k]! <= 0) bad.push('recurso vacío')
  }
  for (let k = 0; k < ruins.count; k++) if (blocked[ruins.y[k]! * size + ruins.x[k]!] !== Bloqueo.Ruina) bad.push('ruina sin marcar')

  for (const id of RESOURCES) {
    const far = report.bases.map((b) => b.distancia[id])
    if (Math.max(...far) > 24) bad.push(`${id} demasiado lejos`)
    if (Math.max(...far) - Math.min(...far) > 7) bad.push(`${id} a distinta distancia`)
    if (report.balance[id] < MIN_BALANCE[id]) bad.push(`${id} mal repartido`)
    if (report.bases.some((b) => b.cantidad[id] <= 0)) bad.push(`una base sin ${id}`)
  }
  if (report.baseDistance.min * STEP < 30 * STEP) bad.push('bases demasiado juntas')
  return [...new Set(bad)]
}

