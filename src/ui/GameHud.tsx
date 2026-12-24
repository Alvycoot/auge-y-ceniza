import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react'
import type { Engine } from '../app/engine.ts'
import type { KeyMap } from '../app/keys.ts'
import { SPEEDS, type Match } from '../app/match.ts'
import type { Card } from '../app/saves.ts'
import type { MissionId } from '../sim/missions/mission.ts'
import { FullscreenButton } from './FullscreenButton.tsx'
import { Sign } from './icons.tsx'
import { Key } from './Key.tsx'
import { Minimap } from './Minimap.tsx'
import { MissionHud } from './MissionHud.tsx'
import { MissionResult } from './MissionResult.tsx'
import { PauseMenu } from './PauseMenu.tsx'
import { ResourceBar } from './ResourceBar.tsx'
import { ResultPanel } from './ResultPanel.tsx'
import { SelectionPanel } from './SelectionPanel.tsx'
import { SettingsPanel, type Preferences } from './SettingsPanel.tsx'
import { clockText, waitingText } from './texts.ts'
import { useMatch, usePulse } from './use-match.ts'

interface Props {
  engine: Engine
  preferences: Preferences
  /** Lo que haya fallado al abrir una partida guardada. */
  error: string | null
  onOpen(card: Card): void
  /** Ir al menú principal, a preparar otra partida o a una misión de la campaña. */
  onMenu(): void
  onPrepare(): void
  onCampaign(id: MissionId): void
}

/**
 * Tras pulsar un botón con el ratón, el teclado vuelve al juego. Si no, la barra
 * espaciadora lo pulsaría otra vez y las flechas cambiarían la última opción tocada.
 */
function returnKeyboard({ target }: FocusEvent<HTMLElement>): void {
  if (!target.matches(':focus-visible') && !(target instanceof HTMLSelectElement)) target.blur()
}

export function GameHud({ engine, preferences, error, onOpen, onMenu, onPrepare, onCampaign }: Props) {
  const match = useMatch(engine)
  const { keys } = preferences
  /** Los ajustes se abren a un lado, sin parar la partida. */
  const [settings, setSettings] = useState(false)
  const [paused, setPaused] = useState(false)
  /** Con la partida acabada, si se han cerrado las cuentas para mirar el mapa. */
  const [looking, setLooking] = useState(false)
  const header = useRef<HTMLDivElement>(null)

  // El panel lateral se abre justo debajo de los botones, que en una ventana estrecha pasan a otra fila.
  useLayoutEffect(() => {
    const top = header.current!
    const watch = new ResizeObserver(() => top.parentElement!.style.setProperty('--botones', `${top.querySelector('.derecha')!.getBoundingClientRect().bottom}px`))
    watch.observe(top)
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    engine.commander.onMenu = () => setPaused(true)
    return () => {
      engine.commander.onMenu = () => {}
    }
  }, [engine])

  // Al empezar otra partida o abrir una guardada, el menú se cierra.
  useEffect(() => {
    setPaused(false)
    setLooking(false)
  }, [match])

  // Se guarda antes de cerrar la pestaña, y el navegador pregunta por si ha sido sin querer.
  useEffect(() => {
    const ask = (event: BeforeUnloadEvent) => {
      engine.keeper.rescue()
      if (engine.match?.atStake) event.preventDefault()
    }
    addEventListener('beforeunload', ask)
    return () => removeEventListener('beforeunload', ask)
  }, [engine])

  if (!match) return null
  const ending = {
    match,
    onRestart: () => engine.restart(),
    onMenu,
    onLook() {
      match.reveal()
      setLooking(true)
    },
  }
  return (
    <>
      <div className="partida" onFocus={returnKeyboard}>
        <SelectionBox engine={engine} />
        <CursorHint engine={engine} />
        <div className="cabecera" ref={header}>
          {/* En alguna misión solo se lleva tropa: no hay pueblo del que dar cuentas. */}
          {match.me.seated && <ResourceBar engine={engine} match={match} keys={keys} />}
          <div className="barra derecha" data-panel>
            <Clock engine={engine} match={match} />
            <Speed engine={engine} match={match} />
            <Fps engine={engine} />
            <button type="button" className="icono" aria-expanded={settings} title="Ajustes y controles" aria-label="Ajustes y controles" onClick={() => setSettings(!settings)}>
              <Sign name="ajustes" />
            </button>
            <FullscreenButton keys={keys} />
            <button type="button" aria-haspopup="dialog" onClick={() => setPaused(true)}>
              Menú
            </button>
          </div>
          <Messages engine={engine} match={match} keys={keys} />
        </div>
        <MissionHud engine={engine} match={match} keys={keys} />
        {settings && (
          <section className="panel lateral" data-panel aria-label="Ajustes">
            <SettingsPanel {...preferences} />
          </section>
        )}
        <div className="tablero">
          <div className="panel marco-minimapa" data-panel>
            <Minimap engine={engine} match={match} />
          </div>
          <SelectionPanel engine={engine} match={match} keys={keys} />
        </div>
        {match.outcome && !looking && (match.mission ? <MissionResult {...ending} onCampaign={onCampaign} /> : <ResultPanel {...ending} onPrepare={onPrepare} />)}
      </div>
      {paused && (
        <PauseMenu
          engine={engine}
          match={match}
          preferences={preferences}
          error={error}
          onClose={() => setPaused(false)}
          onResult={() => {
            setPaused(false)
            setLooking(false)
          }}
          onOpen={onOpen}
          onRestart={ending.onRestart}
          onLeave={onMenu}
          onCampaign={onCampaign}
        />
      )}
    </>
  )
}

/** Recuadro de selección. Se mueve en cada fotograma, así que no pasa por React. */
function SelectionBox({ engine }: { engine: Engine }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    engine.commander.onBox = (rect) => {
      const { style } = box.current!
      style.display = rect ? 'block' : 'none'
      if (!rect) return
      style.transform = `translate(${rect.left}px, ${rect.top}px)`
      style.width = `${rect.right - rect.left}px`
      style.height = `${rect.bottom - rect.top}px`
    }
    return () => {
      engine.commander.onBox = () => {}
    }
  }, [engine])
  return <div className="recuadro" ref={box} />
}

/** Letrero junto al cursor: qué es lo que se señala o por qué no se puede construir ahí. */
function CursorHint({ engine }: { engine: Engine }) {
  const sign = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    engine.commander.onHint = (hint) => {
      const { style, dataset } = sign.current!
      style.display = hint ? 'block' : 'none'
      if (!hint) return
      sign.current!.textContent = hint.text
      dataset.mal = String(hint.bad)
      // Cerca del borde derecho pasa al otro lado del cursor.
      const left = hint.x > innerWidth - 260
      style.transform = `translate(${hint.x + (left ? -14 : 18)}px, ${hint.y + 20}px)${left ? ' translateX(-100%)' : ''}`
    }
    return () => {
      engine.commander.onHint = () => {}
    }
  }, [engine])
  return <div className="letrero" ref={sign} />
}

/** Avisos cortos: lo que se termina, lo que no se puede hacer y dónde atacan. */
function Messages({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  return (
    <ul className="avisos" role="status">
      {match.paused && <Paused engine={engine} match={match} keys={keys} />}
      {match.messages.map(({ id, text, tone, place }) => (
        <li key={id} data-tono={tone}>
          {place ? (
            <button type="button" title="Ir allí" onClick={() => engine.lookAt(place.x, place.y)}>
              {text} <Key code={keys.alarma[0]} />
            </button>
          ) : (
            text
          )}
        </li>
      ))}
    </ul>
  )
}

function Paused({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  const text = () => waitingText(match.waiting)
  usePulse(engine, text)
  return (
    <li>
      En pausa <Key code={keys.pausa[0]} />
      <small>{text()}</small>
    </li>
  )
}

/** Tiempo de partida. */
function Clock({ engine, match }: { engine: Engine; match: Match }) {
  const text = () => clockText(match.seconds)
  usePulse(engine, text)
  return (
    <p className="reloj" title="Tiempo de partida">
      <strong>{text()}</strong>
    </p>
  )
}

function Speed({ engine, match }: { engine: Engine; match: Match }) {
  return (
    <fieldset className="opciones velocidad" title="Lo rápido que pasa el tiempo">
      <div>
        <button type="button" className="icono" aria-pressed={match.paused} title={match.paused ? 'Seguir' : 'Pausa'} aria-label="Pausa" onClick={() => engine.setPaused(!match.paused)}>
          <Sign name="pausa" />
        </button>
        {SPEEDS.map((speed) => (
          <label key={speed}>
            {/* Elegir una velocidad también quita la pausa, aunque sea la que ya había. */}
            <input type="radio" name="velocidad" aria-label={`Velocidad por ${speed}`} checked={match.speed === speed} onChange={() => engine.setSpeed(speed)} onClick={() => engine.setPaused(false)} />
            <span>×{speed}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function Fps({ engine }: { engine: Engine }) {
  const [fps, setFps] = useState<number | null>(null)
  useEffect(() => engine.onFps(setFps), [engine])
  return (
    <p className="fps" title="Imágenes por segundo">
      <strong>{fps === null ? '–' : Math.round(fps)}</strong> <span className="largo">fps</span>
    </p>
  )
}
