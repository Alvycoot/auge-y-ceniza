import edades from '../../data/edades.json' with { type: 'json' }
import edificios from '../../data/edificios.json' with { type: 'json' }
import partida from '../../data/partida.json' with { type: 'json' }
import recursos from '../../data/recursos.json' with { type: 'json' }
import { RESOURCES, type ResourceId } from '../map/types.ts'
import { TICKS } from '../ticks.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../units.ts'

export type Cost = Partial<Record<ResourceId, number>>
/** Una cantidad de cada recurso, en el orden de `RESOURCES`. */
export type Bag = readonly number[]

export type BuildingType = keyof typeof edificios

export interface BuildingStats {
  nombre: string
  descripcion: string
  /** Casillas por lado. */
  lado: number
  alto: number
  /** Edad que lo desbloquea; 0 es la primera. */
  edad: number
  coste: Cost
  /** Segundos que tarda en levantarlo un aldeano solo. */
  tiempo: number
  /** Habitantes a los que da sitio. */
  plazas?: number
  /** Recursos que se pueden dejar en él. */
  guarda?: ResourceId[]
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

export const FOOD = RESOURCES.indexOf('comida')

export const bagOf = (cost: Cost): Bag => RESOURCES.map((id) => cost[id] ?? 0)
export const BUILDING_COST = Object.fromEntries(BUILDING_TYPES.map((type) => [type, bagOf(BUILDINGS[type].coste)])) as Record<BuildingType, Bag>
export const UNIT_COST = UNIT_STATS.map(({ coste }) => bagOf(coste))
export const AGE_COST = AGES.map(({ coste }) => bagOf(coste))

/** Los cultivos se pisan; el resto de los edificios, no. */
export const isWalkable = (type: BuildingType) => BUILDINGS[type].cosecha !== undefined

/** Milésimas de unidad de recurso que se sacan en cada paso. */
const perTick = (perSecond: number) => Math.round((perSecond * 1000) / TICKS)
export const GATHER_RATE = RESOURCES.map((id) => perTick(recursos.tipos[id].ritmo))
export const FARM_RATE = perTick(BUILDINGS.cultivo.cosecha!)

/** Trabajo que pone cada aldeano por paso: los que se suman a una obra rinden algo menos que el primero. */
export const FIRST_BUILDER = 10
export const NEXT_BUILDER = 6
export const effortOf = (type: BuildingType) => BUILDINGS[type].tiempo * TICKS * FIRST_BUILDER

export const VILLAGER = UNIT_TYPES.indexOf('aldeano')
/** En una cola, el turno de pasar de edad. El resto de los números son posiciones en `UNIT_TYPES`. */
export const ADVANCE = 255

export const accepts = (type: BuildingType, resource: number) => BUILDINGS[type].guarda?.includes(RESOURCES[resource]!) ?? false
export const trains = (type: BuildingType, unit: number) => BUILDINGS[type].entrena?.includes(UNIT_TYPES[unit]!) ?? false

/** Pasos que tarda en salir de la cola. */
export const queueTicks = (item: number, age: number) => (item === ADVANCE ? AGES[age + 1]!.tiempo : UNIT_STATS[item]!.tiempo) * TICKS
