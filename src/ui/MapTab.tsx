import { useEffect, useState } from 'react'
import mapas from '../data/mapas.json'
import type { GeneratedMap } from '../app/map-client.ts'
import { randomSeed } from '../app/seeds.ts'
import { sideName, type Side } from '../app/sides.ts'
import { SEED_MAX_LENGTH } from '../sim/map/settings.ts'
import { MAP_SIZES, MAP_TYPES, RESOURCES, type MapSettings, type ResourceId } from '../sim/map/types.ts'
import { Blazon } from './Blazon.tsx'
import { Options, Scale } from './fields.tsx'
import { TerrainIcon } from './icons.tsx'
import { MapPreview } from './MapPreview.tsx'

const RESOURCE_NAMES: Record<ResourceId, string> = { comida: 'Comida', madera: 'Madera', oro: 'Oro', piedra: 'Piedra' }
const number = new Intl.NumberFormat('es-ES')

/** Los ajustes del mapa. */
export function MapControls({ settings, onChange }: { settings: MapSettings; onChange(change: Partial<MapSettings>): void }) {
  return (
    <>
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
        <Options legend="Tamaño" name="tamano" value={settings.tamano} options={MAP_SIZES.map((id) => [id, mapas.tamanos[id].nombre])} onChange={(tamano) => onChange({ tamano })} />
        <Options legend="Jugadores" name="jugadores" value={settings.jugadores} options={[2, 3, 4].map((n) => [n, String(n)])} onChange={(jugadores) => onChange({ jugadores })} />
      </div>
      <Scale label="Agua" low="Seco" high="Lagos" value={settings.agua} onChange={(agua) => onChange({ agua })} />
      <Scale label="Bosques" low="Claros" high="Espesura" value={settings.bosques} onChange={(bosques) => onChange({ bosques })} />
      <Scale label="Riqueza de recursos" low="Escasos" high="Abundantes" value={settings.riqueza} onChange={(riqueza) => onChange({ riqueza })} />
    </>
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

/** Cómo ha salido el mapa: dibujo, datos y reparto de recursos. */
export function MapReport({ result: { map, ms }, sides }: { result: GeneratedMap; sides: readonly Side[] }) {
  const { report } = map
  const { min, max } = report.baseDistance
  return (
    <>
      <MapPreview map={map} sides={sides} />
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
                <Blazon side={sides[base.jugador]!} />
                {sideName(base.jugador, sides.length)}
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
