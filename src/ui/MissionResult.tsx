import dificultades from '../data/dificultades.json'
import { missionAfter } from '../app/campaign.ts'
import type { Match } from '../app/match.ts'
import { MISSIONS, type MissionId } from '../sim/missions/mission.ts'
import { Sign } from './icons.tsx'
import { Portrait } from './Portrait.tsx'
import { Accounts } from './ResultPanel.tsx'
import { timeText } from './texts.ts'

interface Props {
  match: Match
  onRestart(): void
  /** Ir a la campaña, a la misión que se diga. */
  onCampaign(id: MissionId): void
  onMenu(): void
  /** Cerrar esto y quedarse mirando el mapa. */
  onLook(): void
}

/** Cómo ha acabado una misión: qué objetivos se han cumplido y qué viene después. */
export function MissionResult({ match, onRestart, onCampaign, onMenu, onLook }: Props) {
  const { outcome, seconds, difficulty } = match
  const { rules, goals, outcome: ending } = match.simulation.script!
  const { nombre, final, objetivos } = MISSIONS[rules.id]
  const won = outcome === 'gana'
  const next = won ? missionAfter(rules.id) : null
  return (
    <div className="telon">
      <section className="panel resultado mision-acabada" data-panel data-resultado={outcome} role="dialog" aria-labelledby="resultado">
        <header>
          {won && <Portrait who={final.dice} />}
          <div>
            <h1 id="resultado">{won ? 'Victoria' : 'Derrota'}</h1>
            <p>{won ? final.texto : ending!.reason}</p>
            <p className="nota">
              {nombre}, {timeText(seconds)}, dificultad {dificultades[difficulty!].nombre.toLowerCase()}
            </p>
          </div>
        </header>
        <ul className="cumplidos">
          {objetivos.map(({ id, texto, secundario }) => {
            const { state } = goals.get(id)!
            return (
              <li key={id} data-estado={state === 'hecho' ? 'hecho' : 'fallado'}>
                <Sign name={state === 'hecho' ? 'hecho' : 'fallado'} />
                <span>
                  {/* Lo que no se ha llegado a descubrir no se cuenta: queda para la próxima. */}
                  {state === 'oculto' ? (secundario ? 'Uno que no has descubierto' : 'Quedaba algo por hacer') : texto}
                  {secundario && <small> secundario</small>}
                </span>
              </li>
            )
          })}
        </ul>
        <Accounts match={match} />
        {!won && difficulty !== 'facil' && <p className="nota">Si se te resiste, puedes bajar la dificultad en la campaña.</p>}
        <div className="ordenes">
          {won && (
            <button type="button" className="principal" onClick={() => onCampaign(next ?? rules.id)}>
              {next ? 'Siguiente misión' : 'Volver a la campaña'}
            </button>
          )}
          <button type="button" className={won ? undefined : 'principal'} onClick={onRestart}>
            {won ? 'Repetirla' : 'Volver a intentarlo'}
          </button>
          {!won && (
            <button type="button" onClick={() => onCampaign(rules.id)}>
              Volver a la campaña
            </button>
          )}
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
