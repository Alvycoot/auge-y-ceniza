import civilizaciones from '../data/civilizaciones.json' with { type: 'json' }
import type { Armour } from './combat/weapons.ts'
import { BUILDER, BUILDING_TYPES, BUILDINGS, FARM_RATE, GATHER_RATE, type BuildingType } from './economy/rules.ts'
import { RESOURCES, type ResourceId } from './map/types.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitStats, type UnitType } from './units.ts'

export type CivId = keyof typeof civilizaciones
export const CIV_IDS = Object.keys(civilizaciones) as CivId[]

/** Lo que cambia una ventaja. Donde no se dice otra cosa, son multiplicadores. */
export interface Effects {
  /** Lo deprisa que se levanta y se repara. */
  obra?: number
  /** Lo deprisa que se recoge cada recurso, y lo que da un cultivo. */
  ritmo?: Partial<Record<ResourceId, number>>
  cosecha?: number
  /** Parte de lo que costó un edificio rival que se lleva quien lo derriba. */
  botin?: number
  /** Lo que se suma a las tropas de una clase. */
  tropa?: { clase: UnitStats['clase']; alcance?: number; defensa?: Partial<Armour> }
}

export interface Civ {
  nombre: string
  descripcion: string
  /** Título de su pieza y con qué se toca. */
  musica: string
  ventajas: { nombre: string; descripcion: string; efectos: Effects }[]
}

export const CIVS: Record<CivId, Civ> = civilizaciones as Record<CivId, Civ>

/** La unidad que solo tiene cada una. */
export const UNIQUE = Object.fromEntries(CIV_IDS.map((civ) => [civ, UNIT_TYPES.find((_, k) => UNIT_STATS[k]!.civilizacion === civ)!])) as Record<CivId, UnitType>

/** Las cuentas de un bando, con las ventajas de su civilización ya puestas. */
export interface Traits {
  readonly civ: CivId | null
  /** Cómo es cada unidad, en el orden de `UNIT_TYPES`. */
  readonly units: readonly UnitStats[]
  /** Posiciones en `UNIT_TYPES` de lo que se entrena en cada edificio. */
  readonly trains: Readonly<Record<BuildingType, readonly number[]>>
  /** Diezmilésimas que saca un aldeano por paso de cada recurso, en el orden de `RESOURCES`, y de un cultivo. */
  readonly gather: readonly number[]
  readonly farm: number
  /** Trabajo que pone por paso el primero que levanta una obra, y los que se le suman. */
  readonly builder: { readonly first: number; readonly next: number }
  readonly loot: number
}

function improve(stats: UnitStats, bonus: NonNullable<Effects['tropa']>): UnitStats {
  if (stats.clase !== bonus.clase) return stats
  const { filo = 0, flecha = 0, piedra = 0 } = bonus.defensa ?? {}
  const { arma, defensa } = stats
  return {
    ...stats,
    arma: { ...arma, alcance: arma.alcance + (bonus.alcance ?? 0) },
    defensa: { filo: defensa.filo + filo, flecha: defensa.flecha + flecha, piedra: defensa.piedra + piedra },
  }
}

function build(civ: CivId | null): Traits {
  const all = civ ? CIVS[civ].ventajas.map(({ efectos }) => efectos) : []
  /** Multiplica todas las ventajas que hablan de lo mismo. */
  const times = (pick: (effects: Effects) => number | undefined) => all.reduce((sum, effects) => sum * (pick(effects) ?? 1), 1)
  const own = (type: UnitType) => {
    const { civilizacion } = UNIT_STATS[UNIT_TYPES.indexOf(type)]!
    return civilizacion === undefined || civilizacion === civ
  }
  return {
    civ,
    units: UNIT_STATS.map((stats) => all.reduce((better, { tropa }) => (tropa ? improve(better, tropa) : better), stats)),
    trains: Object.fromEntries(BUILDING_TYPES.map((type) => [type, (BUILDINGS[type].entrena ?? []).filter(own).map((unit) => UNIT_TYPES.indexOf(unit))])) as unknown as Traits['trains'],
    gather: GATHER_RATE.map((rate, k) => Math.round(rate * times(({ ritmo }) => ritmo?.[RESOURCES[k]!]))),
    farm: Math.round(FARM_RATE * times(({ cosecha }) => cosecha)),
    builder: { first: Math.round(BUILDER.first * times(({ obra }) => obra)), next: Math.round(BUILDER.next * times(({ obra }) => obra)) },
    loot: all.reduce((sum, { botin }) => sum + (botin ?? 0), 0),
  }
}

/** Las de quien no tiene civilización: sin ventajas y sin unidad propia. */
export const PLAIN = build(null)
const TRAITS = Object.fromEntries(CIV_IDS.map((civ) => [civ, build(civ)])) as Record<CivId, Traits>
export const traitsOf = (civ: CivId | null): Traits => (civ ? TRAITS[civ] : PLAIN)
