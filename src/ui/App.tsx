import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { addFeat, missionSides, nextMission, type Plan } from '../app/campaign.ts'
import type { Engine } from '../app/engine.ts'
import type { KeyMap } from '../app/keys.ts'
import { MapClient, type GeneratedMap } from '../app/map-client.ts'
import type { Sound } from '../app/music.ts'
import type { Card } from '../app/saves.ts'
import { SCENE_MAP } from '../app/scene.ts'
import { randomSeed } from '../app/seeds.ts'
import { PLAYER, resolveSides, type Choice } from '../app/sides.ts'
import { loadDifficulty, loadMap, loadProgress, saveChoices, saveDifficulty, saveKeys, saveMap, saveProgress, saveQuality, saveSound } from '../app/storage.ts'
import juego from '../data/juego.json'
import type { Quality } from '../render/quality.ts'
import type { Difficulty } from '../sim/ai/levels.ts'
import type { CivId } from '../sim/civs.ts'
import { settingsFromQuery, settingsToQuery } from '../sim/map/settings.ts'
import type { GameMap, MapSettings } from '../sim/map/types.ts'
import { MISSION_IDS, MISSIONS, type MissionId } from '../sim/missions/mission.ts'
import { Campaign } from './Campaign.tsx'
import { GameHud } from './GameHud.tsx'
import { MainMenu } from './MainMenu.tsx'
import { Notice } from './Notice.tsx'
import type { Preferences } from './SettingsPanel.tsx'
import { Workshop, type Tab } from './Workshop.tsx'

/** Espera antes de rehacer el mapa 3D, para que arrastrar un control vaya fluido. */
const REBUILD_DELAY = 220
/** Lo que tarda en echarse el telón entre dos pantallas, en milisegundos. En los estilos está el mismo número. */
const CURTAIN = 300

/** `null` hasta que se enseña la primera. */
type Screen = 'menu' | 'preparar' | 'campana' | 'jugar' | null

interface Props {
  engine: Engine
  initialQuality: Quality
  initialKeys: KeyMap
  initialChoices: Choice[]
  initialSound: Sound
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** Deja que se dibujen unos cuantos fotogramas: los primeros de un mapa nuevo van a tirones. */
const settle = async () => {
  for (let k = 0; k < 4; k++) await Promise.race([new Promise(requestAnimationFrame), wait(100)])
}

/** Los enlaces compartidos llevan la semilla de su mapa: abren directamente la partida rápida. */
const shared = new URLSearchParams(location.search)
const WEBGL = shared.has('webgl')

export function App({ engine, initialQuality, initialKeys, initialChoices, initialSound }: Props) {
  const [screen, setScreen] = useState<Screen>(null)
  const [curtain, setCurtain] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [settings, setSettings] = useState(() => (shared.has('semilla') ? settingsFromQuery(location.search) : { ...loadMap(), semilla: randomSeed() }))
  const [result, setResult] = useState<GeneratedMap | null>(null)
  const [mapError, setMapError] = useState<string | null>(null)
  const [busy, setBusy] = useState(true)
  const [tab, setTab] = useState<Tab>('mapa')
  const [quality, setQuality] = useState(initialQuality)
  const [keys, setKeys] = useState(initialKeys)
  const [difficulty, setDifficulty] = useState(loadDifficulty)
  const [choices, setChoices] = useState(initialChoices)
  const [sound, setSound] = useState(initialSound)
  // Cómo quedan los bandos en el mapa que se está enseñando, igual que lo calcula el motor.
  const sides = useMemo(() => (result ? resolveSides(choices, result.map.bases.length, result.map.settings.semilla) : []), [choices, result])
  const [maps] = useState(() => new MapClient())
  /** El fondo del menú se genera una sola vez. */
  const scene = useRef<GeneratedMap | null>(null)
  /** Los últimos ajustes con los que se ha pedido un mapa. */
  const asked = useRef<MapSettings | null>(null)
  const moving = useRef(false)
  // La campaña: lo ganado, la misión elegida y la civilización de quien juega, si la misión la deja escoger.
  const [progress, setProgress] = useState(loadProgress)
  const [mission, setMission] = useState<MissionId>(MISSION_IDS[0]!)
  const [civ, setCiv] = useState<CivId>()
  /** El mapa que se enseña y de qué misión es: mientras se prepara otro, no es el de la elegida. */
  const [land, setLand] = useState<{ id: MissionId; map: GameMap } | null>(null)
  const [veil, setVeil] = useState(false)
  /** Cuántas veces se ha cambiado de misión: solo cuenta la última. */
  const turn = useRef(0)

  // --- De una pantalla a otra ---

  /** Echa el telón, cambia lo que haya que cambiar y lo vuelve a abrir. */
  const travel = useCallback(async (change: () => Promise<void>) => {
    if (moving.current) return
    moving.current = true
    turn.current++
    setCurtain(true)
    setError(null)
    try {
      await wait(CURTAIN)
      setVeil(false)
      await change()
      await settle()
    } finally {
      moving.current = false
      setCurtain(false)
    }
  }, [])

  /** Genera un mapa para prepararlo. Si no sale, queda dicho por qué. */
  const draw = useCallback(
    async (next: MapSettings): Promise<GeneratedMap | null> => {
      asked.current = next
      setBusy(true)
      try {
        const made = await maps.generate(next)
        if (!made) return null
        setResult(made)
        setMapError(null)
        setBusy(false)
        return made
      } catch (reason) {
        setMapError((reason as Error).message)
        setBusy(false)
        return null
      }
    },
    [maps],
  )

  const openMenu = useCallback(
    () =>
      travel(async () => {
        // Las partidas guardadas se leen antes de enseñar el menú, para que «Continuar» no aparezca de golpe.
        const [made] = await Promise.all([scene.current ?? maps.generate(SCENE_MAP), Promise.race([engine.saves.refresh(), wait(1000)])])
        scene.current = made
        engine.show('menu', scene.current!.map)
        engine.start()
        setScreen('menu')
      }),
    [engine, maps, travel],
  )

  const openWorkshop = useCallback(
    (next: MapSettings) =>
      travel(async () => {
        const made = asked.current === next && result ? result : await draw(next)
        if (made) engine.show(tab, made.map)
        engine.start()
        setSettings(next)
        setScreen('preparar')
      }),
    [engine, draw, result, tab, travel],
  )

  const planOf = useCallback((id: MissionId): Plan => ({ mission: { id, difficulty }, sides: missionSides(id, choices[PLAYER], civ) }), [difficulty, choices, civ])

  /** Abre la campaña en una misión o, si no se dice cuál, en la primera que quede por ganar. */
  const openCampaign = useCallback(
    (id: MissionId = nextMission(loadProgress()) ?? MISSION_IDS.at(-1)!) =>
      travel(async () => {
        const made = await maps.generate(MISSIONS[id].mapa)
        if (!made) return
        engine.show('campana', made.map, planOf(id))
        engine.start()
        setMission(id)
        setLand({ id, map: made.map })
        setScreen('campana')
      }),
    [engine, maps, planOf, travel],
  )

  const openSaved = useCallback(
    (card: Card) =>
      travel(async () => {
        try {
          const game = await engine.saves.read(card.id)
          const made = await maps.generate(card.settings)
          if (!game || !made) throw new Error('Falta la partida')
          engine.resume(made.map, card, game)
          setScreen('jugar')
        } catch (reason) {
          console.error(reason)
          setError('No se ha podido abrir esa partida. Puede que se guardara con otra versión del juego')
        }
      }),
    [engine, maps, travel],
  )

  // La primera pantalla.
  const begun = useRef(false)
  useEffect(() => {
    if (begun.current) return
    begun.current = true
    void (shared.has('semilla') ? openWorkshop(settings) : openMenu())
  }, [openMenu, openWorkshop, settings])

  // La dirección de la página lleva el mapa solo mientras se prepara: es lo que se comparte. Así, al recargar en
  // mitad de una partida se vuelve al menú, donde se puede continuar.
  useEffect(() => {
    if (screen === null) return
    const query = [screen === 'preparar' ? settingsToQuery(settings) : '', WEBGL ? 'webgl' : ''].filter(Boolean).join('&')
    history.replaceState(null, '', query ? `?${query}` : location.pathname)
  }, [screen, settings])

  // --- Preparar la partida ---

  useEffect(() => {
    if (screen === 'preparar' && asked.current !== settings) void draw(settings)
  }, [screen, settings, draw])

  useEffect(() => {
    if (screen !== 'preparar' || !result) return
    const timer = setTimeout(() => engine.show(tab, result.map), REBUILD_DELAY)
    return () => clearTimeout(timer)
  }, [engine, screen, result, tab])

  const change = useCallback((part: Partial<MapSettings>) => {
    setSettings((now) => {
      const next = { ...now, ...part }
      saveMap(next)
      return next
    })
  }, [])

  const openTab = (next: Tab) => {
    if (result) engine.show(next, result.map)
    setTab(next)
  }

  const play = () => {
    if (!result) return
    engine.difficulty = difficulty
    engine.show('jugar', result.map)
    setScreen('jugar')
  }

  // --- La campaña ---

  const plan = useMemo(() => planOf(mission), [planOf, mission])
  useEffect(() => {
    if (screen === 'campana' && land?.id === mission) engine.show('campana', land.map, plan)
  }, [engine, screen, land, mission, plan])

  useEffect(() => {
    engine.onVictory = (id, feat) => {
      // Se lee otra vez por si se ha ganado algo en otra pestaña.
      const next = addFeat(loadProgress(), id, feat)
      saveProgress(next)
      setProgress(next)
    }
  }, [engine])

  /** Cambia de misión sin salir de la campaña: mientras se prepara su terreno, ya se puede leer. */
  const chooseMission = async (id: MissionId) => {
    if (id === mission) return
    const mine = ++turn.current
    setMission(id)
    setVeil(true)
    const [made] = await Promise.all([maps.generate(MISSIONS[id].mapa), wait(CURTAIN)])
    if (!made || mine !== turn.current) return
    engine.show('campana', made.map, planOf(id))
    setLand({ id, map: made.map })
    await settle()
    if (mine === turn.current) setVeil(false)
  }

  const playMission = () => {
    if (land?.id !== mission) return
    engine.show('jugar', land.map, plan)
    setScreen('jugar')
  }

  // --- Ajustes ---

  const preferences: Preferences = {
    quality,
    keys,
    sound,
    onQuality(next) {
      setQuality(next)
      saveQuality(next)
      engine.setQuality(next)
    },
    onKeys: useCallback(
      (next: KeyMap) => {
        setKeys(next)
        saveKeys(next)
        engine.setKeys(next)
      },
      [engine],
    ),
    onSound(next) {
      setSound(next)
      saveSound(next)
      engine.setSound(next)
      // Al mover el volumen de los efectos se oye uno, para saber cómo queda.
      if (next.efectos !== sound.efectos) engine.sounds.cue('elegir_tropa')
    },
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

  return (
    <div className="interfaz">
      <div className="velo" data-echado={veil || undefined} />
      {screen === 'menu' && (
        <MainMenu engine={engine} preferences={preferences} progress={progress} error={error} onOpen={openSaved} onQuick={() => openWorkshop(settings)} onCampaign={() => openCampaign()} />
      )}
      {screen === 'campana' && (
        <Campaign
          engine={engine}
          progress={progress}
          plan={plan}
          map={land?.id === mission ? land.map : null}
          onMission={chooseMission}
          onCiv={setCiv}
          onDifficulty={changeDifficulty}
          onEnter={playMission}
          onOpen={openSaved}
          onMenu={openMenu}
        />
      )}
      {screen === 'preparar' && (
        <Workshop
          engine={engine}
          tab={tab}
          settings={settings}
          result={result}
          error={mapError}
          busy={busy}
          difficulty={difficulty}
          choices={choices}
          sides={sides}
          sound={sound}
          onTab={openTab}
          onChoices={changeChoices}
          onChange={change}
          onDifficulty={changeDifficulty}
          onSound={preferences.onSound}
          onEnter={play}
          onMenu={openMenu}
        />
      )}
      {screen === 'jugar' && (
        <GameHud
          engine={engine}
          preferences={preferences}
          error={error}
          onOpen={openSaved}
          onMenu={openMenu}
          onCampaign={openCampaign}
          // La partida puede ser una guardada, de otro mapa que el último que se preparó.
          onPrepare={() => openWorkshop(engine.match?.simulation.map.settings ?? settings)}
        />
      )}
      <div className="cortina" data-echada={curtain || undefined}>
        {screen === null ? <Notice title={juego.nombre}>Preparando el terreno…</Notice> : <p>Preparando el terreno…</p>}
      </div>
    </div>
  )
}
