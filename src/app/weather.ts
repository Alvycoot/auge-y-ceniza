import type { Weather } from '../render/daylight.ts'
import { smoothstep } from '../sim/maths.ts'
import { MISSIONS, type MissionRules } from '../sim/missions/mission.ts'

/** Segundos de partida en los que el sol empieza a subir, y en los que ya es de día. */
const DAWN = { from: 40, to: 210 }

/** Un día cualquiera, sin nada especial. */
export const NOON: Weather = { dawn: 0, mist: 0 }

/** Todas las partidas empiezan al amanecer. En algunas misiones, la niebla no se levanta. */
export const weatherAt = (seconds: number, mission: MissionRules | null): Weather => ({
  dawn: 1 - smoothstep(DAWN.from, DAWN.to, seconds),
  mist: (mission && MISSIONS[mission.id].niebla) ?? 0,
})
