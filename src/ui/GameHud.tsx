import { useEffect, useLayoutEffect, useRef, useState, type FocusEvent } from 'react'
import mapas from '../data/mapas.json'
import type { Engine } from '../app/engine.ts'
import { toggleFullscreen } from '../app/fullscreen.ts'
import type { KeyMap } from '../app/keys.ts'
import { ARMY_SIZES, type Match } from '../app/match.ts'
import type { Quality } from '../render/quality.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { GraphicsPanel } from './GraphicsPanel.tsx'
import { KeysPanel } from './KeysPanel.tsx'
import { Minimap } from './Minimap.tsx'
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
      <div className="barra" data-panel>
        <button type="button" onClick={onBack}>
          Volver al taller
        </button>
        <p>
          <strong>{settings.semilla}</strong> {mapas.tipos[settings.tipo].nombre}
        </p>
      </div>
      <div className="barra derecha" data-panel>
        <Fps engine={engine} />
        <button type="button" aria-expanded={panel === 'controles'} onClick={() => toggle('controles')}>
          Controles
        </button>
        <button type="button" aria-expanded={panel === 'graficos'} onClick={() => toggle('graficos')}>
          Gráficos
        </button>
        <button type="button" onClick={() => void toggleFullscreen(keys)}>
          {fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
        </button>
      </div>
      {panel === 'graficos' && <GraphicsPanel quality={quality} onChange={onQuality} />}
      {panel === 'controles' && <KeysPanel keys={keys} onChange={onKeys} />}
      {match && (
        <div className="tablero">
          <div className="panel marco-minimapa" data-panel>
            <Minimap engine={engine} match={match} />
          </div>
          <SelectionPanel engine={engine} match={match} keys={keys} />
          {panel !== 'controles' && <ArmyPicker engine={engine} match={match} />}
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

/** Mientras no se pueden entrenar tropas, se elige con cuántas probar. */
function ArmyPicker({ engine, match }: { engine: Engine; match: Match }) {
  return (
    <div className="panel ejercito" data-panel>
      <fieldset className="opciones">
        <legend>Tropas de prueba</legend>
        <div>
          {ARMY_SIZES.map((size) => (
            <label key={size}>
              <input type="radio" name="ejercito" checked={match.armySize === size} onChange={() => engine.setArmy(size)} />
              <span>{size}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  )
}

function Fps({ engine }: { engine: Engine }) {
  const [fps, setFps] = useState<number | null>(null)
  useEffect(() => engine.onFps(setFps), [engine])
  return (
    <p className="fps">
      <strong>{fps === null ? '–' : Math.round(fps)}</strong> imágenes/s
    </p>
  )
}
