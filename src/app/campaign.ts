import { DIFFICULTIES, type Difficulty } from '../sim/ai/levels.ts'
import type { CivId } from '../sim/civs.ts'
import { CAMPAIGN, MISSION_IDS, MISSIONS, type MissionId, type MissionRules, type Objective } from '../sim/missions/mission.ts'
import type { Script } from '../sim/missions/script.ts'
import type { UnitType } from '../sim/units.ts'
import { PLAYER, resolveSides, type Choice, type Side } from './sides.ts'

/** Con qué misión se juega, y con qué bandos. */
export interface Plan {
  mission: MissionRules
  sides: readonly Side[]
}

/** Lo mejor que se ha hecho en una misión, contando todas las veces que se ha ganado. */
export interface Feat {
  /** La dificultad más alta en la que se ha ganado. */
  difficulty: Difficulty
  /** Los objetivos secundarios cumplidos. */
  extras: readonly string[]
  /** Los segundos de la vez que menos se tardó. */
  seconds: number
}
export type Progress = Readonly<Partial<Record<MissionId, Feat>>>

/** Los objetivos secundarios de una misión: no hacen falta para ganar. */
export const extrasOf = (id: MissionId): readonly Objective[] => MISSIONS[id].objetivos.filter(({ secundario }) => secundario)

/** Completa lo guardado y descarta lo que no se entienda. */
export function normalizeProgress(raw: unknown): Progress {
  const saved = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<MissionId, unknown>>
  return Object.fromEntries(
    MISSION_IDS.flatMap((id): [MissionId, Feat][] => {
      const feat = saved[id]
      if (typeof feat !== 'object' || feat === null) return []
      const { difficulty, extras, seconds } = feat as Partial<Record<keyof Feat, unknown>>
      const done: unknown[] = Array.isArray(extras) ? extras : []
      return [[id, {
        difficulty: DIFFICULTIES.find((level) => level === difficulty) ?? 'facil',
        extras: extrasOf(id).flatMap((extra) => (done.includes(extra.id) ? [extra.id] : [])),
        seconds: typeof seconds === 'number' && Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0,
      }]]
    }),
  )
}

/** Cada misión se abre al ganar la anterior. Las ganadas se pueden repetir siempre. */
export function isOpen(progress: Progress, id: MissionId): boolean {
  const before = MISSION_IDS[MISSION_IDS.indexOf(id) - 1]
  return before === undefined || progress[id] !== undefined || progress[before] !== undefined
}

/** La primera que queda por ganar, o `null` si ya están todas. */
export const nextMission = (progress: Progress): MissionId | null => MISSION_IDS.find((id) => !progress[id]) ?? null
/** La que va detrás de otra, o `null` si era la última. */
export const missionAfter = (id: MissionId): MissionId | null => MISSION_IDS[MISSION_IDS.indexOf(id) + 1] ?? null
export const missionsWon = (progress: Progress): number => MISSION_IDS.filter((id) => progress[id]).length

/** Apunta una victoria. De las anteriores se queda con lo mejor de cada una. */
export function addFeat(progress: Progress, id: MissionId, feat: Feat): Progress {
  const old = progress[id]
  if (!old) return { ...progress, [id]: feat }
  const harder = DIFFICULTIES.indexOf(feat.difficulty) > DIFFICULTIES.indexOf(old.difficulty)
  return {
    ...progress,
    [id]: {
      difficulty: harder ? feat.difficulty : old.difficulty,
      extras: extrasOf(id).flatMap((extra) => (old.extras.includes(extra.id) || feat.extras.includes(extra.id) ? [extra.id] : [])),
      seconds: Math.min(old.seconds, feat.seconds),
    },
  }
}

/** Lo conseguido en la misión que se acaba de ganar. */
export const featOf = ({ rules, goals }: Script, seconds: number): Feat => ({
  difficulty: rules.difficulty,
  extras: extrasOf(rules.id).flatMap(({ id }) => (goals.get(id)!.state === 'hecho' ? [id] : [])),
  seconds,
})

/** Las tropas que puede llevar un bando porque se las da la misión, aunque no sepa entrenarlas. */
function giftsOf(id: MissionId, player: number): UnitType[] {
  const { inicio, sucesos } = MISSIONS[id]
  const gifts = [...inicio, ...sucesos.flatMap(({ hacer }) => hacer)].flatMap((deed) => ('salen' in deed && (deed.bando ?? PLAYER) === player ? (Object.keys(deed.salen) as UnitType[]) : []))
  return [...new Set(gifts)]
}

/**
 * Los bandos de una misión. Quien juega lleva los colores que tenga elegidos y la civilización
 * que mande la misión, si no deja escoger otra. La Hueste va siempre de ceniza y brasa.
 */
export function missionSides(id: MissionId, mine?: Choice, civ?: CivId): Side[] {
  const { bandos, eligeCiv, mapa } = MISSIONS[id]
  const choices = bandos.map((side, player): Choice => {
    if (player !== PLAYER) return { civ: side.civ, ...CAMPAIGN.hueste }
    return { civ: eligeCiv && civ ? civ : side.civ, primary: mine?.primary ?? null, secondary: mine?.secondary ?? null }
  })
  return resolveSides(choices, bandos.length, mapa.semilla).map((side, player) => ({ ...side, gifts: giftsOf(id, player) }))
}
