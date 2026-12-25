import type { Economy } from '../sim/economy/economy.ts'
import { BUILDINGS, FOOD, LOAD } from '../sim/economy/rules.ts'
import { RESOURCES } from '../sim/map/types.ts'
import { Task, type Units } from '../sim/units.ts'
import { listOf, resourceName } from './messages.ts'

/** Donde trabajan los aldeanos: lo cumple `Match`. */
interface Place {
  readonly units: Units
  readonly economy: Economy
}

/** Lo que llevan entre varios aldeanos de un recurso. */
export interface Load {
  /** Posición en `RESOURCES`, o -1 si no llevan nada ni lo están recogiendo. */
  kind: number
  /** Cuánto llevan y cuánto les cabe. */
  load: number
  room: number
}

/** Lo que ha ido a recoger un aldeano, o -1 si está en otra cosa. */
function gathers({ units, economy }: Place, id: number): number {
  const { task, target } = units.data.Job
  if (task[id] === Task.Gather) return economy.nodes.kind[target[id]!]!
  return task[id] === Task.Farm ? FOOD : -1
}

/** El recurso de un aldeano: el que lleva encima o, si va vacío, el que ha ido a recoger. */
function kindOf(place: Place, id: number): number {
  const { load, kind } = place.units.data.Job
  return load[id] ? kind[id]! : gathers(place, id)
}

/** Lo que llevan encima unos aldeanos, sumado por recursos y siempre en el mismo orden. Quien no lleva ni recoge nada solo cuenta si están todos así. */
export function loadsOf(place: Place, ids: readonly number[]): Load[] {
  const { load } = place.units.data.Job
  const sum = (kind: number) => {
    const own = ids.filter((id) => kindOf(place, id) === kind)
    return { kind, load: own.reduce((all, id) => all + load[id]!, 0), room: own.length * LOAD }
  }
  const busy = [...RESOURCES.keys()].map(sum).filter(({ room }) => room > 0)
  return busy.length > 0 ? busy : [sum(-1)]
}

/** Qué está haciendo un aldeano: «Recoge madera», «Construye: casa»… */
export function workOf(place: Place, id: number): string {
  const { units, economy } = place
  const { task, target, home, kind } = units.data.Job
  if (home[id]) return `Va a guardar ${resourceName(RESOURCES[kind[id]!]!)}`
  const wanted = gathers(place, id)
  if (wanted >= 0) return `Recoge ${resourceName(RESOURCES[wanted]!)}`
  const site = task[id] === Task.Build && economy.buildings.get(target[id]!)
  if (site) return `${site.done ? 'Repara' : 'Construye'}: ${BUILDINGS[site.type].nombre.toLowerCase()}`
  return units.isMoving(id) ? 'De camino' : 'Sin trabajo'
}

/** Lo mismo con lo que lleva y lo que le cabe, para leerlo de un vistazo: «Recoge madera: 6 / 10». */
export function villagerText(place: Place, id: number): string {
  const { load, home, kind } = place.units.data.Job
  const work = workOf(place, id)
  const amount = `${load[id]!} / ${LOAD}`
  if (home[id] || (gathers(place, id) >= 0 && gathers(place, id) === kindOf(place, id))) return `${work}: ${amount}`
  return load[id] ? `${work}. Lleva ${resourceName(RESOURCES[kind[id]!]!)}: ${amount}` : work
}

/** Qué está haciendo cada aldeano, contado: «3 a por madera y 1 sin trabajo». */
export function describeWork(place: Place, ids: readonly number[]): string {
  const { units } = place
  const { task } = units.data.Job
  const counts = new Map<string, number>()
  const add = (what: string) => counts.set(what, (counts.get(what) ?? 0) + 1)
  for (const id of ids) {
    if (task[id] === Task.Gather) add(`a por ${resourceName(RESOURCES[gathers(place, id)]!)}`)
    else if (task[id] === Task.Farm) add('en los cultivos')
    else if (task[id] === Task.Build) add('construyendo')
    else if (task[id] === Task.Deliver) add('llevando su carga')
    else add(units.isMoving(id) ? 'de camino' : 'sin trabajo')
  }
  return listOf([...counts].sort((a, b) => b[1] - a[1]).map(([what, count]) => `${count} ${what}`))
}
