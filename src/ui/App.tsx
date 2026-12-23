import { useCallback, useEffect, useRef, useState } from 'react'
import type { Engine, Mode } from '../app/engine.ts'
import { MapClient, type GeneratedMap } from '../app/map-client.ts'
import type { Quality } from '../render/quality.ts'
import { saveQuality } from '../app/storage.ts'
import { settingsFromQuery, settingsToQuery } from '../sim/map/settings.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { ExploreHud } from './ExploreHud.tsx'
import { Workshop } from './Workshop.tsx'

/** Espera antes de rehacer el mapa 3D, para que arrastrar un control vaya fluido. */
const REBUILD_DELAY = 220

export function App({ engine, initialQuality }: { engine: Engine; initialQuality: Quality }) {
  const [settings, setSettings] = useState(() => settingsFromQuery(location.search))
  const [result, setResult] = useState<GeneratedMap | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [mode, setMode] = useState<Mode>('taller')
  const [quality, setQuality] = useState(initialQuality)
  const client = useRef<MapClient | null>(null)
  const shown = useRef<GeneratedMap | null>(null)

  useEffect(() => {
    client.current ??= new MapClient()
    setBusy(true)
    const mode = new URLSearchParams(location.search).has('webgl') ? '&webgl' : ''
    history.replaceState(null, '', `?${settingsToQuery(settings)}${mode}`)
    client.current.generate(settings).then(
      (next) => {
        if (!next) return
        setResult(next)
        setError(null)
        setBusy(false)
      },
      (reason: Error) => {
        setError(reason.message)
        setBusy(false)
      },
    )
  }, [settings])

  useEffect(() => {
    if (!result || shown.current === result) return
    const show = () => {
      shown.current = result
      engine.setMap(result.map)
      engine.start()
    }
    if (!shown.current) return show()
    const timer = setTimeout(show, REBUILD_DELAY)
    return () => clearTimeout(timer)
  }, [engine, result])

  const change = useCallback((part: Partial<MapSettings>) => setSettings((now) => ({ ...now, ...part })), [])
  const go = (next: Mode) => {
    // Si aún no se ha dibujado el último mapa, se dibuja antes de entrar.
    if (result && shown.current !== result) {
      shown.current = result
      engine.setMap(result.map)
    }
    engine.setMode(next)
    setMode(next)
  }
  const changeQuality = (next: Quality) => {
    setQuality(next)
    saveQuality(next)
    engine.setQuality(next)
  }

  return (
    <div className="interfaz" data-tipo={settings.tipo}>
      {mode === 'taller' ? (
        <Workshop engine={engine} settings={settings} result={result} error={error} busy={busy} onChange={change} onExplore={() => go('explorar')} />
      ) : (
        <ExploreHud engine={engine} settings={settings} quality={quality} onQuality={changeQuality} onBack={() => go('taller')} />
      )}
    </div>
  )
}
