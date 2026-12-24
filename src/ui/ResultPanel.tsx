import { useState } from 'react'
import type { Match } from '../app/match.ts'
import { sideName } from '../app/sides.ts'
import { CIVS } from '../sim/civs.ts'
import { Blazon } from './Blazon.tsx'

const number = new Intl.NumberFormat('es-ES')

/** «24 minutos y 5 segundos». */
function timeText(seconds: number): string {
  const [m, s] = [Math.floor(seconds / 60), seconds % 60]
  const part = (count: number, one: string) => (count === 1 ? `1 ${one}` : `${count} ${one}s`)
  return [m ? part(m, 'minuto') : '', s || !m ? part(s, 'segundo') : ''].filter(Boolean).join(' y ')
}

/** Cómo ha acabado la partida, con las cuentas de cada bando. */
export function ResultPanel({ match, onRestart, onBack }: { match: Match; onRestart(): void; onBack(): void }) {
  const [closed, setClosed] = useState(false)
  const { outcome, seconds, report, sides } = match
  if (!outcome || closed) return null
  const won = outcome === 'gana'
  return (
    <div className="telon">
      <section className="panel resultado" data-panel data-resultado={outcome} role="dialog" aria-labelledby="resultado">
        <h1 id="resultado">{won ? 'Victoria' : 'Derrota'}</h1>
        <p>{won ? `No queda ningún rival en pie. Lo has conseguido en ${timeText(seconds)}.` : `Te has quedado sin centro urbano a los ${timeText(seconds)}.`}</p>
        <table>
          <thead>
            <tr>
              <td />
              <th scope="col">Entrenadas</th>
              <th scope="col">Bajas causadas</th>
              <th scope="col">Bajas sufridas</th>
              <th scope="col">Edificios</th>
              <th scope="col">Derribados</th>
              <th scope="col">Recursos</th>
            </tr>
          </thead>
          <tbody>
            {report.map(({ player, tally }) => (
              <tr key={player}>
                <th scope="row">
                  <Blazon side={sides[player]!} />
                  {sideName(player, sides.length)} <small>{CIVS[sides[player]!.civ].nombre}</small>
                </th>
                {[tally.trained, tally.killed, tally.lost, tally.built, tally.razed, tally.gathered].map((value, k) => (
                  <td key={k}>{number.format(value)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ordenes">
          <button type="button" className="principal" onClick={onRestart}>
            Otra partida en este mapa
          </button>
          <button type="button" onClick={onBack}>
            Preparar otra
          </button>
          <button
            type="button"
            onClick={() => {
              match.reveal()
              setClosed(true)
            }}
          >
            Seguir mirando
          </button>
        </div>
      </section>
    </div>
  )
}
