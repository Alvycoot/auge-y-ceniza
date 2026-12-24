import type { Engine } from '../app/engine.ts'
import type { Match } from '../app/match.ts'
import { MATCHUPS } from '../app/matchups.ts'
import { listOf } from '../app/messages.ts'
import unidades from '../data/unidades.json'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../sim/units.ts'
import { Life } from './Life.tsx'
import { usePulse } from './use-match.ts'

const number = new Intl.NumberFormat('es-ES')
const plurals = (types: readonly UnitType[]) => types.map((type) => unidades[type].plural.toLowerCase())

/** Contra qué es bueno: «jinetes», «edificios»… */
export function strongAgainst(type: UnitType): string {
  const { strong, breaker } = MATCHUPS[type]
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
      {types.size === 1 && <Skills type={UNIT_TYPES[only!]!} />}
    </div>
  )
}

function Skills({ type }: { type: UnitType }) {
  const { arma } = UNIT_STATS[UNIT_TYPES.indexOf(type)]!
  const { weak } = MATCHUPS[type]
  const strong = strongAgainst(type)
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
