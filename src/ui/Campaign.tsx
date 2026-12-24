import { useLayoutEffect, useRef } from 'react'
import dificultades from '../data/dificultades.json'
import { extrasOf, isOpen, missionsWon, type Plan, type Progress } from '../app/campaign.ts'
import type { Engine } from '../app/engine.ts'
import { canOpen, type Card } from '../app/saves.ts'
import { PLAYER } from '../app/sides.ts'
import { DIFFICULTIES, type Difficulty } from '../sim/ai/levels.ts'
import { CIV_IDS, CIVS, type CivId } from '../sim/civs.ts'
import type { GameMap } from '../sim/map/types.ts'
import { CAMPAIGN, MISSION_IDS, MISSIONS, type MissionId } from '../sim/missions/mission.ts'
import { Options } from './fields.tsx'
import { CivIcon, Sign } from './icons.tsx'
import { MapPreview } from './MapPreview.tsx'
import { useCards } from './SavesPanel.tsx'
import { clockText } from './texts.ts'
import { usePanels } from './use-panels.ts'

interface Props {
  engine: Engine
  progress: Progress
  /** La misión elegida, con sus bandos y su dificultad. */
  plan: Plan
  /** Su mapa, o `null` mientras se prepara. */
  map: GameMap | null
  onMission(id: MissionId): void
  onCiv(civ: CivId): void
  onDifficulty(difficulty: Difficulty): void
  onEnter(): void
  onOpen(card: Card): void
  onMenu(): void
}

/** La campaña: el camino de las misiones a un lado y, al otro, lo que se cuenta de la elegida. */
export function Campaign({ engine, progress, plan, map, onMission, onCiv, onDifficulty, onEnter, onOpen, onMenu }: Props) {
  const left = useRef<HTMLElement>(null)
  const right = useRef<HTMLElement>(null)
  usePanels(engine, left, right)
  // Al cambiar de misión, su texto se lee desde el principio.
  const { id, difficulty } = plan.mission
  useLayoutEffect(() => void right.current!.scrollTo(0, 0), [id])
  const saved = useCards(engine.saves)?.find((card) => card.mission?.id === id && canOpen(card))
  const won = missionsWon(progress)
  return (
    <div className="taller campana">
      <section className="panel ajustes" data-panel ref={left} aria-label="Campaña">
        <header>
          <button type="button" className="icono" title="Volver al menú" aria-label="Volver al menú" onClick={onMenu}>
            <Sign name="volver" />
          </button>
          <h1>{CAMPAIGN.nombre}</h1>
        </header>
        <p className="nota">{won === MISSION_IDS.length ? 'Campaña terminada: el valle es vuestro. Puedes repetir cualquier misión.' : CAMPAIGN.lema}</p>
        <ol className="camino">
          {MISSION_IDS.map((one, k) => (
            <Step key={one} id={one} number={k + 1} progress={progress} chosen={one === id} onChoose={() => onMission(one)} />
          ))}
        </ol>
        <div className="acciones">
          <div className="rivales">
            <Options legend="Dificultad" name="dificultad" value={difficulty} options={DIFFICULTIES.map((level) => [level, dificultades[level].nombre])} onChange={onDifficulty} />
          </div>
          <button type="button" className="principal" onClick={onEnter} disabled={!map}>
            Empezar la misión
          </button>
          {saved && (
            <button type="button" title="Seguir la última partida guardada de esta misión" onClick={() => onOpen(saved)}>
              Continuar, {clockText(saved.seconds)}
            </button>
          )}
        </div>
      </section>
      <aside className="panel ficha" data-panel ref={right} aria-label="La misión" aria-busy={!map}>
        <Briefing progress={progress} plan={plan} map={map} onCiv={onCiv} />
      </aside>
    </div>
  )
}

/** Una misión en el camino: ganada, abierta o aún cerrada. */
function Step({ id, number, progress, chosen, onChoose }: { id: MissionId; number: number; progress: Progress; chosen: boolean; onChoose(): void }) {
  const { nombre, lema } = MISSIONS[id]
  const feat = progress[id]
  const open = isOpen(progress, id)
  const extras = extrasOf(id)
  return (
    <li data-estado={feat ? 'ganada' : open ? 'abierta' : 'cerrada'}>
      <button type="button" aria-pressed={chosen} disabled={!open} title={open ? undefined : 'Se abre al ganar la anterior'} onClick={onChoose}>
        <i className="hito">{feat ? <Sign name="hecho" /> : open ? number : <Sign name="cerrado" />}</i>
        <span>
          <strong>{nombre}</strong>
          <small>{feat ? `${dificultades[feat.difficulty].nombre}, ${feat.extras.length} de ${extras.length} secundarios` : lema}</small>
        </span>
      </button>
    </li>
  )
}

function Briefing({ progress, plan: { mission, sides }, map, onCiv }: Pick<Props, 'progress' | 'plan' | 'map' | 'onCiv'>) {
  const { nombre, lema, resumen, minutos, eligeCiv } = MISSIONS[mission.id]
  const feat = progress[mission.id]
  const { civ } = sides[PLAYER]!
  return (
    <div className="mision">
      <p className="nota">
        Misión {MISSION_IDS.indexOf(mission.id) + 1} de {MISSION_IDS.length}
      </p>
      <h2>{nombre}</h2>
      <p className="lema">{lema}</p>
      {resumen.map((text) => (
        <p key={text}>{text}</p>
      ))}
      {map ? <MapPreview map={map} sides={sides.slice(0, 1)} label="El terreno visto desde arriba, con el sitio donde empiezas" /> : <div className="marco-mapa" />}
      {eligeCiv ? (
        <fieldset>
          <legend>Tu pueblo</legend>
          <div className="rejilla-tipos seguidos">
            {CIV_IDS.map((one) => (
              <label key={one} className="tipo">
                <input type="radio" name="pueblo" checked={one === civ} onChange={() => onCiv(one)} />
                <CivIcon civ={one} />
                <span>{CIVS[one].nombre}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <dl className="datos">
        {!eligeCiv && (
          <div>
            <dt>Tu pueblo</dt>
            <dd>{CIVS[civ].nombre}</dd>
          </div>
        )}
        <div>
          <dt>Suele durar</dt>
          <dd>{minutos} minutos</dd>
        </div>
        {feat && (
          <div>
            <dt>Tu mejor tiempo</dt>
            <dd>{clockText(feat.seconds)}</dd>
          </div>
        )}
      </dl>
      <h3>Objetivos secundarios</h3>
      <ul className="secundarios">
        {extrasOf(mission.id).map(({ id, texto, oculto }) => {
          const done = feat?.extras.includes(id) ?? false
          return (
            <li key={id} data-estado={done ? 'hecho' : 'abierto'}>
              <Sign name={done ? 'hecho' : 'pendiente'} />
              {oculto && !done ? 'Uno que tendrás que descubrir' : texto}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
