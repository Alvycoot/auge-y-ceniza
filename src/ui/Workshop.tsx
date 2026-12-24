import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import dificultades from '../data/dificultades.json'
import mapas from '../data/mapas.json'
import type { Engine } from '../app/engine.ts'
import type { GeneratedMap } from '../app/map-client.ts'
import { randomSeed } from '../app/seeds.ts'
import { DIFFICULTIES, type Difficulty } from '../sim/ai/levels.ts'
import { SEED_MAX_LENGTH } from '../sim/map/settings.ts'
import { MAP_SIZES, MAP_TYPES, RESOURCES, type MapSettings, type ResourceId } from '../sim/map/types.ts'
import { TerrainIcon } from './icons.tsx'
import { MapPreview } from './MapPreview.tsx'
import { PLAYER_COLORS } from './players.ts'

const RESOURCE_NAMES: Record<ResourceId, string> = { comida: 'Comida', madera: 'Madera', oro: 'Oro', piedra: 'Piedra' }
const number = new Intl.NumberFormat('es-ES')

interface Props {
  engine: Engine
  settings: MapSettings
  result: GeneratedMap | null
  error: string | null
  busy: boolean
  difficulty: Difficulty
  onChange(change: Partial<MapSettings>): void
  onDifficulty(difficulty: Difficulty): void
  onEnter(): void
}

export function Workshop({ engine, settings, result, error, busy, difficulty, onChange, onDifficulty, onEnter }: Props) {
  const left = useRef<HTMLElement>(null)
  const right = useRef<HTMLElement>(null)

  // El mapa 3D se centra en el hueco que dejan los dos paneles.
  useLayoutEffect(() => {
    const measure = () => {
      const width = window.innerWidth
      const share = (el: HTMLElement | null) => (el ? el.getBoundingClientRect().width / width : 0)
      engine.setPanels(share(left.current), share(right.current))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [engine])

  return (
    <div className="taller">
      <section className="panel ajustes" data-panel ref={left} aria-label="Ajustes del mapa">
        <header>
          <p className="juego">Auge y Ceniza</p>
          <h1>Taller de mapas</h1>
        </header>
        <SeedField value={settings.semilla} onChange={(semilla) => onChange({ semilla })} />
        <fieldset className="tipos">
          <legend>Terreno</legend>
          <div className="rejilla-tipos">
            {MAP_TYPES.map((tipo) => (
              <label key={tipo} className="tipo">
                <input type="radio" name="tipo" checked={settings.tipo === tipo} onChange={() => onChange({ tipo })} />
                <TerrainIcon type={tipo} />
                <span>{mapas.tipos[tipo].nombre}</span>
              </label>
            ))}
          </div>
          <p className="nota">{mapas.tipos[settings.tipo].descripcion}</p>
        </fieldset>
        <div className="fila">
          <Choice legend="Tamaño" name="tamano" value={settings.tamano} options={MAP_SIZES.map((id) => [id, mapas.tamanos[id].nombre])} onChange={(tamano) => onChange({ tamano })} />
          <Choice legend="Jugadores" name="jugadores" value={settings.jugadores} options={[2, 3, 4].map((n) => [n, String(n)])} onChange={(jugadores) => onChange({ jugadores })} />
        </div>
        <Scale label="Agua" low="Seco" high="Lagos" value={settings.agua} onChange={(agua) => onChange({ agua })} />
        <Scale label="Bosques" low="Claros" high="Espesura" value={settings.bosques} onChange={(bosques) => onChange({ bosques })} />
        <Scale label="Riqueza de recursos" low="Escasos" high="Abundantes" value={settings.riqueza} onChange={(riqueza) => onChange({ riqueza })} />
        <div className="acciones">
          <div className="rivales">
            <Choice legend={settings.jugadores > 2 ? 'Rivales' : 'Rival'} name="dificultad" value={difficulty} options={DIFFICULTIES.map((id) => [id, dificultades[id].nombre])} onChange={onDifficulty} />
            <p className="nota">{dificultades[difficulty].descripcion}</p>
          </div>
          <button type="button" className="principal" onClick={onEnter} disabled={!result || busy || error !== null}>
            Empezar la partida
          </button>
          <CopyLink />
          <a href={`${import.meta.env.BASE_URL}licencias.txt`} target="_blank" rel="noreferrer">
            Créditos y licencias
          </a>
        </div>
      </section>

      <aside className="panel ficha" data-panel ref={right} aria-label="Vista previa del mapa" aria-busy={busy}>
        {error ? (
          <p className="aviso" role="alert">
            {error} Cambia la semilla o baja un poco el agua.
          </p>
        ) : (
          result && <MapReport result={result} />
        )}
      </aside>
    </div>
  )
}

function SeedField({ value, onChange }: { value: string; onChange(seed: string): void }) {
  const [text, setText] = useState(value)
  // Si la semilla cambia desde fuera se actualiza el texto, pero no mientras se escribe.
  useEffect(() => setText((now) => (now.trim() === value ? now : value)), [value])
  return (
    <div className="semilla">
      <label htmlFor="semilla">Semilla</label>
      <div>
        <input
          id="semilla"
          value={text}
          maxLength={SEED_MAX_LENGTH}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            setText(e.target.value)
            if (e.target.value.trim()) onChange(e.target.value.trim())
          }}
          onBlur={() => setText(value)}
        />
        <button type="button" onClick={() => onChange(randomSeed())}>
          Otra al azar
        </button>
      </div>
      <p className="nota">La misma semilla con los mismos ajustes da siempre el mismo mapa.</p>
    </div>
  )
}

function Choice<T extends string | number>(props: { legend: string; name: string; value: T; options: [T, string][]; onChange(value: T): void }) {
  return (
    <fieldset className="opciones">
      <legend>{props.legend}</legend>
      <div>
        {props.options.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name={props.name} checked={props.value === value} onChange={() => props.onChange(value)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function Scale(props: { label: string; low: string; high: string; value: number; onChange(value: number): void }) {
  const id = `control-${props.label.split(' ')[0]!.toLowerCase()}`
  return (
    <div className="escala">
      <label htmlFor={id}>{props.label}</label>
      <output htmlFor={id}>{props.value}</output>
      <input id={id} type="range" min={0} max={100} step={5} value={props.value} style={{ '--v': props.value } as CSSProperties} onChange={(e) => props.onChange(Number(e.target.value))} />
      <span>{props.low}</span>
      <span>{props.high}</span>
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

function MapReport({ result: { map, ms } }: { result: GeneratedMap }) {
  const { report } = map
  const { min, max } = report.baseDistance
  return (
    <>
      <MapPreview map={map} />
      <dl className="datos">
        <div>
          <dt>Huella</dt>
          <dd className="huella">{report.fingerprint}</dd>
        </div>
        <div>
          <dt>Agua y bosque</dt>
          <dd>
            {report.waterPercent} % y {report.forestPercent} %
          </dd>
        </div>
        <div>
          <dt>De base a base</dt>
          <dd>{min === max ? min : `${min} a ${max}`} casillas</dd>
        </div>
        <div>
          <dt>Generado</dt>
          <dd>
            en {Math.max(1, Math.round(ms))} ms, {report.attempts === 1 ? 'a la primera' : `al intento ${report.attempts}`}
          </dd>
        </div>
      </dl>
      <table>
        <caption>Recursos cerca de cada base</caption>
        <thead>
          <tr>
            <td />
            {RESOURCES.map((id) => (
              <th key={id} scope="col">
                {RESOURCE_NAMES[id]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {report.bases.map((base) => (
            <tr key={base.jugador}>
              <th scope="row">
                <i style={{ background: PLAYER_COLORS[base.jugador]!.hex }} />
                <span>Jugador {base.jugador + 1}</span>
              </th>
              {RESOURCES.map((id) => (
                <td key={id}>{number.format(base.cantidad[id])}</td>
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Equilibrio</th>
            {RESOURCES.map((id) => (
              <td key={id}>{Math.round(report.balance[id] * 100)} %</td>
            ))}
          </tr>
        </tfoot>
      </table>
    </>
  )
}
