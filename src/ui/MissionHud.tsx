import { useEffect, useState } from 'react'
import type { Engine } from '../app/engine.ts'
import type { KeyMap } from '../app/keys.ts'
import type { Match } from '../app/match.ts'
import { CHARACTERS, type Objective } from '../sim/missions/mission.ts'
import type { Script } from '../sim/missions/script.ts'
import { Sign } from './icons.tsx'
import { Phrase } from './Phrase.tsx'
import { Portrait } from './Portrait.tsx'
import { clockText } from './texts.ts'
import { usePulse } from './use-match.ts'

/** Lo que una misión añade a la pantalla de juego: sus objetivos y quien habla. */
export function MissionHud({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  if (!match.mission || match.outcome) return null
  return (
    <div className="guion">
      <Objectives engine={engine} match={match} keys={keys} />
      <Speech engine={engine} match={match} keys={keys} />
    </div>
  )
}

/** Cuánto se lleva hecho de un objetivo y cuánto tiempo queda. */
export function countOf(script: Script, objective: Objective): string {
  const [progress, left] = [script.progressOf(objective), script.timeLeft(objective)]
  return [progress && `${progress.now} de ${progress.goal}`, left !== null && clockText(Math.ceil(left))].filter(Boolean).join(', ')
}

/** Los objetivos que hay por delante, con lo que se lleva hecho. Se pueden recoger para ver mejor el mapa. */
function Objectives({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  const [open, setOpen] = useState(true)
  /** Del que se ha pedido la ayuda. */
  const [asked, setAsked] = useState<string | null>(null)
  const script = match.simulation.script!
  // Las cuentas y los relojes cambian solos, y los que ya se han resuelto se retiran al cabo de un rato.
  usePulse(engine, () => match.objectives().map((one) => `${one.id} ${countOf(script, one)}`).join())
  const all = match.objectives()
  const extras = all.filter(({ secundario }) => secundario)
  const main = all.filter(({ secundario }) => !secundario)
  const goalOf = ({ id }: Objective) => script.goals.get(id)!
  const pending = (one: Objective) => goalOf(one).state === 'abierto'
  /** Solo uno enseña la ayuda: el que se haya pulsado o, si no, el que acabe de salir. */
  const newest = main.filter(pending).toSorted((a, b) => goalOf(b).since - goalOf(a).since)[0]
  const helped = all.find((one) => one.id === asked && pending(one)) ?? newest
  const line = (objective: Objective) => {
    const { id, texto, ayuda } = objective
    const { state } = goalOf(objective)
    const place = state === 'abierto' ? match.placeOf(objective) : null
    const count = state === 'abierto' ? countOf(script, objective) : ''
    const words = (
      <>
        {texto}
        {count && (
          <>
            {' '}
            <strong>{count}</strong>
          </>
        )}
      </>
    )
    return (
      <li key={id} data-estado={state}>
        <Sign name={state === 'hecho' ? 'hecho' : state === 'fallado' ? 'fallado' : 'pendiente'} />
        <span>
          {ayuda && state === 'abierto' && objective !== helped ? (
            <button type="button" title="Cómo se hace" onClick={() => setAsked(id)}>
              {words}
            </button>
          ) : (
            words
          )}
          {ayuda && objective === helped && (
            <small>
              <Phrase text={ayuda} keys={keys} />
            </small>
          )}
        </span>
        {place && (
          <button type="button" className="icono" title="Ver dónde es" aria-label={`Ver dónde es: ${texto}`} onClick={() => engine.lookAt(place.x, place.y)}>
            <Sign name="sitio" />
          </button>
        )}
      </li>
    )
  }
  return (
    <section className="panel objetivos" data-panel aria-label="Objetivos">
      <header>
        <h2>Objetivos</h2>
        <button type="button" className="icono" title="Repetir lo último que te han dicho" aria-label="Repetir lo último que te han dicho" disabled={match.talk!.line !== null} onClick={() => match.repeatLines()}>
          <Sign name="charla" />
        </button>
        <button type="button" className="icono" title={open ? 'Recoger' : 'Desplegar'} aria-label="Objetivos" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Sign name="plegar" />
        </button>
      </header>
      {open && (
        <>
          <ul>{main.map(line)}</ul>
          {extras.length > 0 && (
            <>
              <h3>Secundarios</h3>
              <ul>{extras.map(line)}</ul>
            </>
          )}
        </>
      )}
    </section>
  )
}

/** Quien habla y lo que dice. No para la partida: se pasa sola, con un clic o con Intro. */
function Speech({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  const { line, more, read } = match.talk!
  const talking = line !== null
  useEffect(() => {
    if (!talking) return
    const onKey = (event: KeyboardEvent) => {
      if ((event.code !== 'Enter' && event.code !== 'NumpadEnter') || event.repeat || match.held) return
      // Con algo enfocado, la tecla es suya.
      if (event.target instanceof HTMLElement && event.target !== document.body) return
      match.nextLine()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [match, talking])
  if (!line) return null
  const { who, text, place } = line
  const { nombre, cargo } = CHARACTERS[who]
  return (
    <section key={read} className="panel dialogo" data-panel data-quien={who} aria-label={`Habla ${nombre}`} aria-live="polite">
      <Portrait who={who} />
      <div>
        <h2>
          {nombre} <small>{cargo}</small>
        </h2>
        <p>
          <Phrase text={text} keys={keys} />
        </p>
        <div className="ordenes">
          <button type="button" onClick={() => match.nextLine()}>
            {more ? 'Seguir' : 'Entendido'} <kbd>Intro</kbd>
          </button>
          {place && (
            <button type="button" onClick={() => engine.lookAt(place.x, place.y)}>
              Ver dónde
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
