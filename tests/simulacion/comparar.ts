import { expect } from 'vitest'
import type { Simulation } from '../../src/sim/simulation.ts'
import { MAX_UNITS } from '../../src/sim/units.ts'

/** Se calcula en cada paso, o es de otra pieza que ya se compara aparte. */
const WORKING = new Set(
  [
    'nextX nextY moving steer pushed walled cramped beside cellStart cellOf sorted pairs pairCount',
    'count first next besieger crowd hurt hurtBy hurtFrom wounded shaken to from',
    'camp purse sources busy started version events',
    // Las rutas ya contestadas esperan en otro sitio, y las zonas pueden llevar otros números.
    'source paths early regions stale world numbers',
  ].flatMap((names) => names.split(' ')),
)

/** Compara dos partidas por dentro, campo a campo y también los privados. Devuelve dónde se diferencian. */
function differences(a: unknown, b: unknown, alive: readonly number[], path = '', seen = new Set<unknown>()): string[] {
  if (Object.is(a, b) || typeof a === 'function') return []
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return [`${path}: ${String(a)} y ${String(b)}`]
  if (seen.has(a)) return []
  seen.add(a)
  if (ArrayBuffer.isView(a)) {
    const [one, other] = [a as Uint8Array, b as Uint8Array]
    const places = one.length === MAX_UNITS ? alive : one.keys()
    for (const k of places) if (!Object.is(one[k], other[k])) return [`${path}[${k}]: ${one[k]} y ${other[k]}`]
    return one.length === other.length ? [] : [`${path}: ${one.length} y ${other.length} valores`]
  }
  if (a instanceof Map || a instanceof Set) return differences([...a], [...(b as Set<unknown>)], alive, path, seen)
  const names = new Set([...Object.keys(a), ...Object.keys(b)])
  const own = !Array.isArray(a) && Object.getPrototypeOf(a) !== Object.prototype
  return [...names].flatMap((name) => (own && WORKING.has(name) && !(path.endsWith('warband') && name === 'next') ? [] : differences(a[name as never], b[name as never], alive, `${path}.${name}`, seen)))
}

/** En qué se diferencian dos partidas que deberían ser iguales. */
export const compare = (a: Simulation, b: Simulation): string[] => {
  expect(b.units.all).toEqual(a.units.all)
  return differences(a, b, a.units.all)
}
