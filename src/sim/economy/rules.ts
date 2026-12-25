import edades from '../../data/edades.json' with { type: 'json' }
import edificios from '../../data/edificios.json' with { type: 'json' }
import partida from '../../data/partida.json' with { type: 'json' }
import recursos from '../../data/recursos.json' with { type: 'json' }
import type { Armour, Weapon } from '../combat/weapons.ts'
import { RESOURCES, type ResourceId } from '../map/types.ts'
import { TICKS } from '../ticks.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../units.ts'

export type Cost = Partial<Record<ResourceId, number>>
/** Una cantidad de cada recurso, en el orden de `RESOURCES`. */
export type Bag = readonly number[]

export type BuildingType = keyof typeof edificios

export interface BuildingStats {
  nombre: string
  plural: string
  descripcion: string
  /** Casillas por lado. */
  lado: number
  alto: number
  /** Edad que lo desbloquea; 0 es la primera. */
  edad: number
  coste: Cost
  /** Segundos que tarda en levantarlo un aldeano solo. */
  tiempo: number
  vida: number
  /** Casillas que se alcanzan a ver desde él. */
  vista: number
  /** Con lo que dispara a los rivales que se acercan. */
  arma?: Weapon
  /** Habitantes a los que da sitio. */
  plazas?: number
  /** Recursos que se pueden dejar en él. */
  guarda?: ResourceId[]
  /** Unidades que salen de él. De las que son de una civilización, cada bando solo entrena las suyas. */
  entrena?: UnitType[]
  /** Comida por segundo que saca de él un aldeano. */
  cosecha?: number
  /** Desde él se pasa de edad. */
  avanza?: boolean
}

export interface AgeStats {
  nombre: string
  corto: string
  coste: Cost
  tiempo: number
}

export const BUILDING_TYPES = Object.keys(edificios) as BuildingType[]
export const BUILDINGS = edificios as Record<BuildingType, BuildingStats>
export const AGES: readonly AgeStats[] = edades
export const START = partida
export const MAX_POPULATION = partida.poblacionMaxima
export const MAX_QUEUE = partida.cola
/** Lo que carga un aldeano en cada viaje. */
export const LOAD = partida.carga

/** Lo que aguantan las paredes de cada clase de golpe. */
export const WALLS: Armour = partida.muros
/** Reparar entero un edificio cuesta esta parte de lo que costó, y va así de rápido respecto a levantarlo. */
export const REPAIR = partida.reparar

export const FOOD = RESOURCES.indexOf('comida')

export const bagOf = (cost: Cost): Bag => RESOURCES.map((id) => cost[id] ?? 0)
export const BUILDING_COST = Object.fromEntries(BUILDING_TYPES.map((type) => [type, bagOf(BUILDINGS[type].coste)])) as Record<BuildingType, Bag>
export const UNIT_COST = UNIT_STATS.map(({ coste }) => bagOf(coste))
export const AGE_COST = AGES.map(({ coste }) => bagOf(coste))

/** Los cultivos se pisan; el resto de los edificios, no. */
export const isWalkable = (type: BuildingType) => BUILDINGS[type].cosecha !== undefined

/** Partes en las que se cuenta cada unidad de recurso mientras se va sacando. */
export const GRAIN = 10_000
/** Las que se sacan en cada paso. */
const perTick = (perSecond: number) => Math.round((perSecond * GRAIN) / TICKS)
export const GATHER_RATE = RESOURCES.map((id) => perTick(recursos.tipos[id].ritmo))
export const FARM_RATE = perTick(BUILDINGS.cultivo.cosecha!)

/** Trabajo que pone cada aldeano por paso: los que se suman a una obra rinden algo menos que el primero. */
export const BUILDER = { first: 20, next: 12 }
export const effortOf = (type: BuildingType) => BUILDINGS[type].tiempo * TICKS * BUILDER.first

/** Vida que tiene una obra sin golpes cuando lleva puesto ese trabajo. */
export const healthAt = (type: BuildingType, work: number) => Math.floor(BUILDINGS[type].vida * (0.1 + (0.9 * work) / effortOf(type)))
/** Las reparaciones se pagan por adelantado, a trozos: lo que cuesta cada uno y la vida que cubre. */
const PATCHES = 20
const patchCost = (type: BuildingType): Bag => BUILDING_COST[type].map((amount) => Math.ceil((amount * REPAIR.coste) / PATCHES))
export const PATCH_COST = Object.fromEntries(BUILDING_TYPES.map((type) => [type, patchCost(type)])) as Record<BuildingType, Bag>
export const patchOf = (type: BuildingType) => Math.ceil(BUILDINGS[type].vida / PATCHES)
/** Vida que repone en un paso quien pone ese trabajo. */
export const mendOf = (type: BuildingType, work: number) => Math.max(1, Math.round((BUILDINGS[type].vida * work * REPAIR.ritmo) / effortOf(type)))

export const VILLAGER = UNIT_TYPES.indexOf('aldeano')
export const SCOUT = UNIT_TYPES.indexOf('explorador')
/** En una cola, el turno de pasar de edad. El resto de los números son posiciones en `UNIT_TYPES`. */
export const ADVANCE = 255

export const accepts = (type: BuildingType, resource: number) => BUILDINGS[type].guarda?.includes(RESOURCES[resource]!) ?? false

/** Pasos que tarda en salir de la cola. */
export const queueTicks = (item: number, age: number) => (item === ADVANCE ? AGES[age + 1]!.tiempo : UNIT_STATS[item]!.tiempo) * TICKS
