import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import dificultades from '../data/dificultades.json'
import type { Engine, Mode } from '../app/engine.ts'
import type { GeneratedMap } from '../app/map-client.ts'
import type { Sound } from '../app/music.ts'
import { PLAYER, type Choice, type Side } from '../app/sides.ts'
import { DIFFICULTIES, type Difficulty } from '../sim/ai/levels.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { Options, Tabs } from './fields.tsx'
import { Sign } from './icons.tsx'
import { MapControls, MapReport } from './MapTab.tsx'
import { CivCard, SidesControls } from './SidesTab.tsx'

/** Lo que se puede preparar antes de empezar. */
export type Tab = Extract<Mode, 'mapa' | 'bandos'>
const TABS: readonly [Tab, string][] = [['mapa', 'El mapa'], ['bandos', 'Los bandos']]

interface Props {
  engine: Engine
  tab: Tab
  settings: MapSettings
  result: GeneratedMap | null
  error: string | null
  busy: boolean
  difficulty: Difficulty
  /** Lo elegido para cada bando y cómo queda en este mapa. */
  choices: readonly Choice[]
  sides: readonly Side[]
  sound: Sound
  onTab(tab: Tab): void
  onChoices(choices: Choice[]): void
  onChange(change: Partial<MapSettings>): void
  onDifficulty(difficulty: Difficulty): void
  onSound(sound: Sound): void
  onEnter(): void
  onMenu(): void
}

/** La partida rápida: el mapa, los bandos y la dificultad. */
export function Workshop({ engine, tab, settings, result, error, busy, difficulty, choices, sides, sound, onTab, onChoices, onChange, onDifficulty, onSound, onEnter, onMenu }: Props) {
  const left = useRef<HTMLElement>(null)
  const right = useRef<HTMLElement>(null)
  const [focus, setFocus] = useState(PLAYER)
  // Con menos jugadores, el bando que se estaba cambiando puede haberse quedado fuera.
  const chosen = focus < sides.length ? focus : PLAYER
  useEffect(() => engine.setFocus(chosen), [engine, chosen])

  // La vista 3D se centra en el hueco que dejan los dos paneles. En una ventana estrecha, la ficha va abajo y no cuenta.
  useLayoutEffect(() => {
    const measure = () => {
      const share = (el: HTMLElement) => {
        const { top, width } = el.getBoundingClientRect()
        return top > 0 ? 0 : width / window.innerWidth
      }
      engine.setPanels(share(left.current!), share(right.current!))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [engine])

  const ready = result !== null && !busy && error === null
  const side = sides[chosen]
  return (
    <div className="taller">
      <section className="panel ajustes" data-panel ref={left} aria-label="Preparar la partida">
        <header>
          <button type="button" className="icono" title="Volver al menú" aria-label="Volver al menú" onClick={onMenu}>
            <Sign name="volver" />
          </button>
          <h1>Partida rápida</h1>
        </header>
        <Tabs label="Qué preparar" value={tab} options={TABS} onChange={onTab} />
        <div className="pagina" role="tabpanel" aria-labelledby={`pestana-${tab}`}>
          {tab === 'mapa' ? <MapControls settings={settings} onChange={onChange} /> : side && <SidesControls choices={choices} sides={sides} focus={chosen} onFocus={setFocus} onChoices={onChoices} />}
        </div>
        <div className="acciones">
          <div className="rivales">
            <Options legend={settings.jugadores > 2 ? 'Rivales' : 'Rival'} name="dificultad" value={difficulty} options={DIFFICULTIES.map((id) => [id, dificultades[id].nombre])} onChange={onDifficulty} />
            <p className="nota">{dificultades[difficulty].descripcion}</p>
          </div>
          <button type="button" className="principal" onClick={onEnter} disabled={!ready}>
            Empezar la partida
          </button>
          <CopyLink />
        </div>
      </section>

      <aside className="panel ficha" data-panel ref={right} aria-label={tab === 'mapa' ? 'Vista previa del mapa' : 'La civilización'} aria-busy={busy}>
        {error ? (
          <p className="aviso" role="alert">
            {error} Cambia la semilla o baja un poco el agua.
          </p>
        ) : tab === 'mapa' ? (
          result && <MapReport result={result} sides={sides} />
        ) : (
          side && <CivCard civ={side.civ} music={engine.music} sound={sound} onSound={onSound} />
        )}
      </aside>
    </div>
  )
}

function CopyLink() {
  const [state, setState] = useState<'listo' | 'copiado' | 'fallo'>('listo')
  useEffect(() => {
    if (state === 'listo') return
    const timer = setTimeout(() => setState('listo'), 2200)
    return () => clearTimeout(timer)
  }, [state])
  const copy = () => navigator.clipboard.writeText(location.href).then(() => setState('copiado'), () => setState('fallo'))
  return (
    <button type="button" onClick={copy} aria-live="polite">
      {state === 'copiado' ? 'Enlace copiado' : state === 'fallo' ? 'No se pudo copiar' : 'Copiar enlace'}
    </button>
  )
}
