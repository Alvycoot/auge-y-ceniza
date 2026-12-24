import { useCallback, useEffect, useRef, useState } from 'react'
import type { Engine, Mode } from '../app/engine.ts'
import { MapClient, type GeneratedMap } from '../app/map-client.ts'
import type { KeyMap } from '../app/keys.ts'
import { loadDifficulty, saveDifficulty, saveKeys, saveQuality } from '../app/storage.ts'
import type { Quality } from '../render/quality.ts'
import type { Difficulty } from '../sim/ai/levels.ts'
import { settingsFromQuery, settingsToQuery } from '../sim/map/settings.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { GameHud } from './GameHud.tsx'
import { Workshop } from './Workshop.tsx'

/** Espera antes de rehacer el mapa 3D, para que arrastrar un control vaya fluido. */
const REBUILD_DELAY = 220

export function App({ engine, initialQuality, initialKeys }: { engine: Engine; initialQuality: Quality; initialKeys: KeyMap }) {
  const [settings, setSettings] = useState(() => settingsFromQuery(location.search))
  const [result, setResult] = useState<GeneratedMap | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [mode, setMode] = useState<Mode>('taller')
  const [quality, setQuality] = useState(initialQuality)
  const [keys, setKeys] = useState(initialKeys)
  const [difficulty, setDifficulty] = useState(loadDifficulty)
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
    engine.difficulty = difficulty
    engine.setMode(next)
    setMode(next)
  }
  const changeQuality = (next: Quality) => {
    setQuality(next)
    saveQuality(next)
    engine.setQuality(next)
  }

  const changeDifficulty = (next: Difficulty) => {
    setDifficulty(next)
    saveDifficulty(next)
  }

  const changeKeys = useCallback(
    (next: KeyMap) => {
      setKeys(next)
      saveKeys(next)
      engine.setKeys(next)
    },
    [engine],
  )

  return (
    <div className="interfaz" data-tipo={settings.tipo}>
      {mode === 'taller' ? (
        <Workshop engine={engine} settings={settings} result={result} error={error} busy={busy} difficulty={difficulty} onChange={change} onDifficulty={changeDifficulty} onEnter={() => go('jugar')} />
      ) : (
        <GameHud engine={engine} settings={settings} quality={quality} keys={keys} onQuality={changeQuality} onKeys={changeKeys} onBack={() => go('taller')} />
      )}
    </div>
  )
}
