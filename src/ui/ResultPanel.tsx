import dificultades from '../data/dificultades.json'
import type { Match } from '../app/match.ts'
import { CIVS } from '../sim/civs.ts'
import type { Tally } from '../sim/economy/treasury.ts'
import { Blazon } from './Blazon.tsx'
import { HistoryChart } from './HistoryChart.tsx'
import { mapText, timeText } from './texts.ts'

const number = new Intl.NumberFormat('es-ES')

/** Las cuentas que se comparan. En las bajas sufridas, lo mejor es tener pocas. */
const COLUMNS: [key: keyof Tally, name: string, best: 'max' | 'min'][] = [
  ['trained', 'Entrenadas', 'max'],
  ['killed', 'Bajas causadas', 'max'],
  ['lost', 'Bajas sufridas', 'min'],
  ['built', 'Edificios', 'max'],
  ['razed', 'Derribados', 'max'],
  ['gathered', 'Recursos', 'max'],
]

interface Props {
  match: Match
  onRestart(): void
  onPrepare(): void
  onMenu(): void
  /** Cerrar esto y quedarse mirando el mapa. */
  onLook(): void
}

/** Cómo ha acabado la partida, con las cuentas de cada bando. */
export function ResultPanel({ match, onRestart, onPrepare, onMenu, onLook }: Props) {
  const { outcome, seconds, difficulty } = match
  if (!outcome) return null
  const won = outcome === 'gana'
  return (
    <div className="telon">
      <section className="panel resultado" data-panel data-resultado={outcome} role="dialog" aria-labelledby="resultado">
        <header>
          <h1 id="resultado">{won ? 'Victoria' : 'Derrota'}</h1>
          <p>{won ? `No queda ningún rival en pie. Lo has conseguido en ${timeText(seconds)}.` : `Te has quedado sin centro urbano a los ${timeText(seconds)}.`}</p>
          <p className="nota">
            {mapText(match.simulation.map.settings)}
            {difficulty && `, dificultad ${dificultades[difficulty].nombre.toLowerCase()}`}
          </p>
        </header>
        <Accounts match={match} />
        {/* De una partida muy corta no hay nada que contar. */}
        {match.history.army.length > 3 && <HistoryChart match={match} />}
        <div className="ordenes">
          <button type="button" className="principal" onClick={onRestart}>
            Otra partida en este mapa
          </button>
          <button type="button" onClick={onPrepare}>
            Preparar otra
          </button>
          <button type="button" onClick={onMenu}>
            Menú principal
          </button>
          <button type="button" onClick={onLook}>
            Seguir mirando
          </button>
        </div>
      </section>
    </div>
  )
}

/** Las cuentas de cada bando, una al lado de otra. */
export function Accounts({ match }: { match: Match }) {
  const { report, sides } = match
  return (
    <table>
      <thead>
        <tr>
          <td />
          {COLUMNS.map(([key, name]) => (
            <th key={key} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {report.map(({ player, tally }) => (
          <tr key={player}>
            <th scope="row">
              <Blazon side={sides[player]!} />
              {match.nameOf(player)} <small>{CIVS[sides[player]!.civ].nombre}</small>
            </th>
            {COLUMNS.map(([key, , best]) => (
              <td key={key} data-mejor={tally[key] === Math[best](...report.map((other) => other.tally[key])) || undefined}>
                {number.format(tally[key])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
