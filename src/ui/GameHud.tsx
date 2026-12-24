import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react'
import mapas from '../data/mapas.json'
import type { Engine } from '../app/engine.ts'
import { toggleFullscreen } from '../app/fullscreen.ts'
import type { KeyMap } from '../app/keys.ts'
import { SPEEDS, type Match } from '../app/match.ts'
import type { Quality } from '../render/quality.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { GraphicsPanel } from './GraphicsPanel.tsx'
import { Sign } from './icons.tsx'
import { KeysPanel } from './KeysPanel.tsx'
import { Minimap } from './Minimap.tsx'
import { ResourceBar } from './ResourceBar.tsx'
import { SelectionPanel } from './SelectionPanel.tsx'
import { useMatch } from './use-match.ts'

interface Props {
  engine: Engine
  settings: MapSettings
  quality: Quality
  keys: KeyMap
  onQuality(quality: Quality): void
  onKeys(keys: KeyMap): void
  onBack(): void
}

type SidePanel = 'graficos' | 'controles' | null

/**
 * Tras pulsar un botón con el ratón, el teclado vuelve al juego. Si no, la barra
 * espaciadora lo pulsaría otra vez y las flechas cambiarían la última opción tocada.
 */
function returnKeyboard({ target }: FocusEvent<HTMLElement>): void {
  if (!target.matches(':focus-visible') && !(target instanceof HTMLSelectElement)) target.blur()
}

export function GameHud({ engine, settings, quality, keys, onQuality, onKeys, onBack }: Props) {
  const match = useMatch(engine)
  const [panel, setPanel] = useState<SidePanel>(null)
  const [fullscreen, setFullscreen] = useState(document.fullscreenElement !== null)

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])

  const toggle = (id: SidePanel) => setPanel(panel === id ? null : id)
  return (
    <div className="partida" onFocus={returnKeyboard}>
      <SelectionBox engine={engine} />
      <CursorHint engine={engine} />
      <div className="cabecera">
        {match && <ResourceBar engine={engine} match={match} keys={keys} />}
        <div className="barra derecha" data-panel>
          {match && <Speed engine={engine} match={match} />}
          <Fps engine={engine} />
          <button type="button" aria-expanded={panel === 'controles'} onClick={() => toggle('controles')}>
            Controles
          </button>
          <button type="button" aria-expanded={panel === 'graficos'} onClick={() => toggle('graficos')}>
            Gráficos
          </button>
          <button type="button" className="icono" aria-pressed={fullscreen} title={fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'} aria-label="Pantalla completa" onClick={() => void toggleFullscreen(keys)}>
            <Sign name="completa" />
          </button>
          <button type="button" title={`${settings.semilla}, ${mapas.tipos[settings.tipo].nombre.toLowerCase()}`} onClick={onBack}>
            Volver<span className="largo"> al taller</span>
          </button>
        </div>
        {match && <Messages messages={match.messages} />}
      </div>
      {panel === 'graficos' && <GraphicsPanel quality={quality} onChange={onQuality} />}
      {panel === 'controles' && <KeysPanel keys={keys} onChange={onKeys} />}
      {match && (
        <div className="tablero">
          <div className="panel marco-minimapa" data-panel>
            <Minimap engine={engine} match={match} />
          </div>
          <SelectionPanel engine={engine} match={match} keys={keys} />
        </div>
      )}
    </div>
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

/** Avisos cortos: lo que se termina y lo que no se puede hacer. */
function Messages({ messages }: { messages: Match['messages'] }) {
  return (
    <ul className="avisos" role="status">
      {messages.map(({ id, text, tone }) => (
        <li key={id} data-tono={tone}>
          {text}
        </li>
      ))}
    </ul>
  )
}

function Speed({ engine, match }: { engine: Engine; match: Match }) {
  return (
    <fieldset className="opciones velocidad" title="Lo rápido que pasa el tiempo">
      <div>
        {SPEEDS.map((speed) => (
          <label key={speed}>
            <input type="radio" name="velocidad" aria-label={`Velocidad por ${speed}`} checked={match.speed === speed} onChange={() => engine.setSpeed(speed)} />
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
    <p className="fps">
      <strong>{fps === null ? '–' : Math.round(fps)}</strong> <span className="largo">imágenes/s</span>
    </p>
  )
}
