import type { Engine } from '../app/engine.ts'
import type { Match } from '../app/match.ts'
import { matchupOf } from '../app/matchups.ts'
import { listOf } from '../app/messages.ts'
import unidades from '../data/unidades.json'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../sim/units.ts'
import { Life } from './Life.tsx'
import { usePulse } from './use-match.ts'

const number = new Intl.NumberFormat('es-ES')
const plurals = (types: readonly UnitType[]) => types.map((type) => unidades[type].plural.toLowerCase())

/** Contra qué es bueno, entre lo que puede encontrarse enfrente: «jinetes», «edificios»… */
export function strongAgainst(type: UnitType, foes: readonly UnitType[]): string {
  const { strong, breaker } = matchupOf(type, foes)
  return listOf([...plurals(strong), ...(breaker ? ['edificios'] : [])])
}

/** La vida de lo elegido y, si es todo del mismo tipo, cómo pelea. */
export function UnitFacts({ engine, match, ids }: { engine: Engine; match: Match; ids: readonly number[] }) {
  const { Health, Unit } = match.units.data
  const life = () => {
    let now = 0
    let whole = 0
    for (const id of ids) {
      now += Health.now[id]!
      whole += UNIT_STATS[Unit.type[id]!]!.vida
    }
    return { now, whole }
  }
  usePulse(engine, () => String(life().now))
  const { now, whole } = life()
  const types = new Set(ids.map((id) => Unit.type[id]!))
  const [only] = types
  return (
    <div className="hechos">
      <Life now={now} whole={whole} />
      {types.size === 1 && <Skills match={match} player={Unit.player[ids[0]!]!} index={only!} />}
    </div>
  )
}

function Skills({ match, player, index }: { match: Match; player: number; index: number }) {
  // Con las ventajas de su civilización ya puestas.
  const { arma } = match.economy.players[player]!.traits.units[index]!
  if (!arma.dano) return <p className="nota">{unidades[UNIT_TYPES[index]!].descripcion}</p>
  const type = UNIT_TYPES[index]!
  const foes = match.foesOf(player)
  const { weak } = matchupOf(type, foes)
  const strong = strongAgainst(type, foes)
  return (
    <p className="nota">
      Ataque <strong>{arma.dano}</strong>
      {arma.vuelo ? (
        <>
          {' '}
          a <strong>{number.format(arma.alcance)}</strong> casillas
        </>
      ) : (
        ' cuerpo a cuerpo'
      )}
      .
      {strong && (
        <>
          {' '}
          Fuerte contra <strong>{strong}</strong>.
        </>
      )}
      {weak.length > 0 && (
        <>
          {' '}
          Débil ante <strong>{listOf(plurals(weak))}</strong>.
        </>
      )}
    </p>
  )
}
