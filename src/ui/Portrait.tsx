import { CHARACTERS, type Speaker } from '../sim/missions/mission.ts'
import haldor from './retratos/haldor.webp'
import marcia from './retratos/marcia.webp'
import nebet from './retratos/nebet.webp'
import tizon from './retratos/tizon.webp'

const FACES: Record<Speaker, string> = { marcia, haldor, nebet, tizon }

/** La cara de un personaje de la campaña. */
export const Portrait = ({ who }: { who: Speaker }) => <img className="retrato" data-quien={who} src={FACES[who]} alt={CHARACTERS[who].nombre} width={128} height={128} />
