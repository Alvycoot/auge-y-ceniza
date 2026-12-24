import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Engine, Mode } from '../app/engine.ts'
import { MapClient, type GeneratedMap } from '../app/map-client.ts'
import type { KeyMap } from '../app/keys.ts'
import { resolveSides, type Choice } from '../app/sides.ts'
import type { Sound } from '../app/music.ts'
import { loadDifficulty, saveChoices, saveDifficulty, saveKeys, saveQuality, saveSound } from '../app/storage.ts'
import type { Quality } from '../render/quality.ts'
import type { Difficulty } from '../sim/ai/levels.ts'
import { settingsFromQuery, settingsToQuery } from '../sim/map/settings.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { GameHud } from './GameHud.tsx'
import { Workshop, type Tab } from './Workshop.tsx'

/** Espera antes de rehacer el mapa 3D, para que arrastrar un control vaya fluido. */
const REBUILD_DELAY = 220

interface Props {
  engine: Engine
  initialQuality: Quality
  initialKeys: KeyMap
  initialChoices: Choice[]
  initialSound: Sound
}

export function App({ engine, initialQuality, initialKeys, initialChoices, initialSound }: Props) {
  const [settings, setSettings] = useState(() => settingsFromQuery(location.search))
  const [result, setResult] = useState<GeneratedMap | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [mode, setMode] = useState<Mode>('mapa')
  /** La pestaña a la que se vuelve al dejar la partida. */
  const [tab, setTab] = useState<Tab>('mapa')
  const [quality, setQuality] = useState(initialQuality)
  const [keys, setKeys] = useState(initialKeys)
  const [difficulty, setDifficulty] = useState(loadDifficulty)
  const [choices, setChoices] = useState(initialChoices)
  const [sound, setSound] = useState(initialSound)
  // Cómo quedan los bandos en el mapa que se está enseñando, igual que lo calcula el motor.
  const sides = useMemo(() => (result ? resolveSides(choices, result.map.bases.length, result.map.settings.semilla) : []), [choices, result])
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
    if (next !== 'jugar') setTab(next)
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

  const changeChoices = (next: Choice[]) => {
    setChoices(next)
    saveChoices(next)
    engine.setChoices(next)
  }

  const changeSound = (next: Sound) => {
    setSound(next)
    saveSound(next)
    engine.music.setSound(next)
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
      {mode === 'jugar' ? (
        <GameHud engine={engine} settings={settings} quality={quality} keys={keys} sound={sound} onQuality={changeQuality} onKeys={changeKeys} onSound={changeSound} onBack={() => go(tab)} />
      ) : (
        <Workshop
          engine={engine}
          tab={mode}
          settings={settings}
          result={result}
          error={error}
          busy={busy}
          difficulty={difficulty}
          choices={choices}
          sides={sides}
          sound={sound}
          onTab={go}
          onChoices={changeChoices}
          onChange={change}
          onDifficulty={changeDifficulty}
          onSound={changeSound}
          onEnter={() => go('jugar')}
        />
      )}
    </div>
  )
}
