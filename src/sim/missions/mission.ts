import campana from '../../data/campana.json' with { type: 'json' }
import ceniza from '../../data/misiones/ceniza.json' with { type: 'json' }
import lumbre from '../../data/misiones/lumbre.json' with { type: 'json' }
import martillos from '../../data/misiones/martillos.json' with { type: 'json' }
import paso from '../../data/misiones/paso.json' with { type: 'json' }
import pozos from '../../data/misiones/pozos.json' with { type: 'json' }
import vado from '../../data/misiones/vado.json' with { type: 'json' }
import { DIFFICULTIES, type Difficulty } from '../ai/levels.ts'
import type { CivId } from '../civs.ts'
import type { BuildingType } from '../economy/rules.ts'
import type { MapSettings, ResourceId } from '../map/types.ts'
import type { UnitType } from '../units.ts'

/**
 * Cómo se escribe una misión. Todo sale de un JSON: el mapa, lo que hay al empezar, lo que
 * hay que conseguir y lo que va pasando. `script.ts` lo pone en marcha.
 */

/** Una cantidad, o tres: en fácil, en normal y en difícil. */
export type Amount = number | readonly number[]
/** Un sitio de los de la misión, por su nombre; una casilla, o lo que está a tantas casillas de un sitio. `base0` es la base del primer bando. */
export type Spot = string | readonly (string | number)[]
/** Tropas y edificios, y cuántos de cada. `tropa` son todas las unidades que pelean. */
export type Census = Partial<Record<UnitType | BuildingType | 'tropa', Amount>>
/** Cuánto hay de cada recurso. */
export type Hoard = Partial<Record<ResourceId, Amount>>

/** Algo que puede cumplirse. Si dice varias cosas, tienen que darse todas a la vez. */
export interface When {
  /** Segundos desde el principio. */
  segundos?: Amount
  /** Segundos desde que ocurrió un suceso o se cumplió un objetivo. */
  tras?: readonly [what: string, seconds: Amount]
  /** Objetivos cumplidos, y objetivos que ya no se pueden cumplir. */
  hecho?: string | readonly string[]
  fallado?: string
  /** Quien juega ha hecho algo en la pantalla: mover la cámara, seleccionar con un recuadro… */
  senal?: string
  /** Lo que tiene ahora quien juega, y lo que ha entrenado o construido desde el principio. */
  tiene?: Census
  hace?: Census
  /** Lo que ha perdido. */
  pierde?: Census
  /** Aldeanos trabajando en cada cosa. */
  trabajan?: Partial<Record<ResourceId | 'cultivo', Amount>>
  edad?: number
  /** Grupos de los que ya no queda nadie en pie, ni tropa ni edificio. */
  acabado?: string | readonly string[]
  /** Cuántos han caído de un grupo. */
  caen?: Readonly<Record<string, Amount>>
  /** Alguien ha llegado a un sitio: un grupo o, si no se dice, cualquiera de quien juega. */
  llega?: { a: Spot; radio: number; quien?: string; cuantos?: Amount | 'todos' }
  /** Se ve a alguien de un grupo. */
  ve?: string
  /** Un bando se ha quedado sin centro urbano. */
  caido?: number
  /** Que no se cumpla algo, y que se cumpla una de varias cosas. */
  no?: When
  alguna?: readonly When[]
}

/** Lo que hace un grupo mientras nadie le mande otra cosa. */
export type Duty =
  /** Va a un sitio atacando lo que encuentre, pasando antes por otros, y después busca a quien quede. */
  | { ataca: Spot; por?: readonly Spot[] }
  /** Da vueltas entre unos cuantos sitios. */
  | { ronda: readonly Spot[] }
  /** Va a un sitio sin pararse a pelear. */
  | { va: Spot }
  /** Recoge el recurso que tenga más cerca. */
  | { recoge: ResourceId }

/** Algo que ocurre. La primera clave dice qué. */
export type Deed =
  /** Alguien habla. `mira` es el sitio del que habla. */
  | { dice: Speaker; texto: string; mira?: Spot }
  /** Enseña un objetivo que estaba oculto. */
  | { objetivo: string }
  /** Aparecen unas tropas. Sin `bando`, son de quien juega. */
  | { salen: Partial<Record<UnitType, Amount>>; en: Spot; bando?: number; grupo?: string; hacia?: Spot; orden?: Duty }
  /** Hay un edificio terminado, o varios, en el solar libre más cercano. */
  | { pon: BuildingType; en: Spot; bando?: number; grupo?: string; cuantos?: Amount }
  | { manda: string; orden: Duty }
  /** Un grupo de quien juega se queda donde está unos segundos, le manden lo que le manden. */
  | { para: string; segundos: Amount }
  /** Recursos para quien juega. */
  | { da: Hoard }
  /** Un grupo cambia de bando, con sus edificios. */
  | { entrega: string; a: number }
  /** Quien juega conoce los alrededores de un sitio. */
  | { descubre: Spot; radio: number }

export interface Objective {
  id: string
  texto: string
  /** Cómo se hace. */
  ayuda?: string
  secundario?: boolean
  /** No se enseña desde el principio: lo hace un suceso o el objetivo del que va detrás. */
  oculto?: boolean
  tras?: string
  hecho?: When
  falla?: When
  /** Segundos que hay que aguantar, y segundos que hay para hacerlo, desde que se enseña. */
  aguanta?: Amount
  antes?: Amount
  /** Se cumple al ganar, si no ha fallado antes. */
  alFinal?: boolean
  /** Lo que se cuenta si por no cumplirlo se pierde la misión. */
  derrota?: string
  /** Dónde es: un sitio o un grupo. */
  marca?: Spot
}

export interface Happening {
  id: string
  cuando: When
  /** Segundos tras los que vuelve a ocurrir, si se sigue cumpliendo. */
  repite?: Amount
  hacer: readonly Deed[]
}

export interface MissionSide {
  civ: CivId
  /** Edad en la que empieza y lo que tiene guardado. */
  edad?: Amount
  reserva?: Hoard
  /** Piensa solo: lo bien que lo hace en cada dificultad. */
  rival?: readonly Difficulty[]
}

export interface Mission {
  nombre: string
  /** Una línea para la lista de misiones, y lo que se cuenta antes de empezar y al ganar. */
  lema: string
  resumen: readonly string[]
  final: { dice: Speaker; texto: string }
  /** Minutos que suele durar. */
  minutos: number
  mapa: MapSettings
  /** La niebla que no se levanta en toda la misión: 1 es la de un amanecer, y con más sube hasta las lomas. Solo se ve: no tapa a nadie. */
  niebla?: number
  /** La del mapa que da esa semilla: si cambia, los sitios ya no valen. */
  huella: string
  /** Sube cuando cambia algo que impide seguir una misión guardada. */
  version: number
  /** Civilizaciones entre las que se puede elegir. Si no se dice, solo la de su bando. */
  eligeCiv?: boolean
  bandos: readonly MissionSide[]
  sitios: Readonly<Record<string, readonly number[]>>
  inicio: readonly Deed[]
  objetivos: readonly Objective[]
  sucesos: readonly Happening[]
}

export type Speaker = keyof typeof campana.personajes
export interface Character {
  nombre: string
  cargo: string
}
export const CHARACTERS: Record<Speaker, Character> = campana.personajes
export const CAMPAIGN = campana

/** En el orden en que se juegan. */
export const MISSIONS = { lumbre, vado, paso, pozos, martillos, ceniza } as unknown as Record<MissionId, Mission>
export type MissionId = 'lumbre' | 'vado' | 'paso' | 'pozos' | 'martillos' | 'ceniza'
export const MISSION_IDS = Object.keys(MISSIONS) as MissionId[]

/** Con qué misión se juega y lo difícil que es. */
export interface MissionRules {
  id: MissionId
  difficulty: Difficulty
}

export const amountAt = (amount: Amount, difficulty: Difficulty): number => (typeof amount === 'number' ? amount : amount[DIFFICULTIES.indexOf(difficulty)]!)

/** Los bandos que piensan solos y lo bien que lo hacen. */
export const rivalsOf = ({ id, difficulty }: MissionRules): Record<number, Difficulty> =>
  Object.fromEntries(MISSIONS[id].bandos.flatMap(({ rival }, player) => (rival ? [[player, rival[DIFFICULTIES.indexOf(difficulty)]!]] : [])))
