import { useEffect, useState } from 'react'
import mapas from '../data/mapas.json'
import type { Engine } from '../app/engine.ts'
import { toggleFullscreen } from '../app/fullscreen.ts'
import type { Quality } from '../render/quality.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { GraphicsPanel } from './GraphicsPanel.tsx'

interface Props {
  engine: Engine
  settings: MapSettings
  quality: Quality
  onQuality(quality: Quality): void
  onBack(): void
}

export function ExploreHud({ engine, settings, quality, onQuality, onBack }: Props) {
  const [graphics, setGraphics] = useState(false)
  const [fullscreen, setFullscreen] = useState(document.fullscreenElement !== null)
  const [hint, setHint] = useState(true)

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', sync)
    const timer = setTimeout(() => setHint(false), 9000)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      clearTimeout(timer)
    }
  }, [])

  return (
    <div className="explorar">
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
        <button type="button" aria-expanded={graphics} onClick={() => setGraphics(!graphics)}>
          Gráficos
        </button>
        <button type="button" onClick={() => void toggleFullscreen()}>
          {fullscreen ? 'Salir de pantalla completa' : 'Pantalla completa'}
        </button>
      </div>
      {graphics && <GraphicsPanel quality={quality} onChange={onQuality} />}
      <p className={hint ? 'pista' : 'pista oculta'} aria-hidden={!hint}>
        <kbd>W</kbd>
        <kbd>A</kbd>
        <kbd>S</kbd>
        <kbd>D</kbd> o el borde de la pantalla para moverte. La rueda acerca y aleja.
      </p>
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
