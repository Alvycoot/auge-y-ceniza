import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import dificultades from '../data/dificultades.json'
import type { Engine, Mode } from '../app/engine.ts'
import type { GeneratedMap } from '../app/map-client.ts'
import type { Sound } from '../app/music.ts'
import { PLAYER, type Choice, type Side } from '../app/sides.ts'
import { DIFFICULTIES, type Difficulty } from '../sim/ai/levels.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { Options } from './fields.tsx'
import { MapControls, MapReport } from './MapTab.tsx'
import { CivCard, SidesControls } from './SidesTab.tsx'

/** Lo que se puede preparar antes de empezar. */
export type Tab = Exclude<Mode, 'jugar'>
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
}

export function Workshop({ engine, tab, settings, result, error, busy, difficulty, choices, sides, sound, onTab, onChoices, onChange, onDifficulty, onSound, onEnter }: Props) {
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
          <p className="juego">Auge y Ceniza</p>
          <a href={`${import.meta.env.BASE_URL}licencias.txt`} target="_blank" rel="noreferrer">
            Créditos
          </a>
          <h1>Nueva partida</h1>
        </header>
        <Tabs value={tab} onChange={onTab} />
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

function Tabs({ value, onChange }: { value: Tab; onChange(tab: Tab): void }) {
  // Con las flechas se pasa de una a otra, como en cualquier lista de pestañas.
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    const next = TABS[(TABS.findIndex(([id]) => id === value) + step + TABS.length) % TABS.length]![0]
    onChange(next)
    document.getElementById(`pestana-${next}`)?.focus()
  }
  return (
    <div className="pestanas" role="tablist" aria-label="Qué preparar" onKeyDown={move}>
      {TABS.map(([id, label]) => (
        <button key={id} id={`pestana-${id}`} type="button" role="tab" aria-selected={id === value} tabIndex={id === value ? 0 : -1} onClick={() => onChange(id)}>
          {label}
        </button>
      ))}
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
