import { levelOf, QUALITY_LEVELS, qualityOf, SHADOW_PRESETS, type Quality, type QualityLevel, type Switch } from '../render/quality.ts'

const LEVEL_NAMES: Record<QualityLevel, string> = { baja: 'Baja', media: 'Media', alta: 'Alta' }
const EFFECTS: [key: Switch, label: string, help: string][] = [
  ['oclusion', 'Sombra en los rincones', 'Oscurece bajo los árboles y junto a los muros'],
  ['relieve', 'Relieve y brillo', 'Detalle en suelo, roca y piedra'],
  ['resplandor', 'Resplandor del fuego', 'Un halo alrededor de llamas y antorchas'],
  ['contorno', 'Contorno de las unidades', 'Luz en los bordes, con el tono de su bando'],
  ['fondo', 'Luces en el fondo del agua', 'La red de luz que dibujan las ondas'],
  ['reflejos', 'Reflejos en el agua', 'Árboles, edificios y tropas se ven en ella'],
  ['niebla', 'Niebla en los valles', 'Se posa en las zonas bajas; al amanecer, más'],
  ['hojas', 'Luz a través de las hojas', 'El sol las atraviesa y tiñe el lado en sombra'],
  ['suavizado', 'Bordes suavizados', 'Quita el diente de sierra'],
]

export function GraphicsSettings({ quality, onChange }: { quality: Quality; onChange(quality: Quality): void }) {
  const level = levelOf(quality)
  const set = (change: Partial<Quality>) => onChange({ ...quality, ...change })
  return (
    <>
      <fieldset className="opciones">
        <legend>Calidad{level ? '' : ' (a tu gusto)'}</legend>
        <div>
          {QUALITY_LEVELS.map((id) => (
            <label key={id}>
              <input type="radio" name="calidad" checked={level === id} onChange={() => onChange(qualityOf(id))} />
              <span>{LEVEL_NAMES[id]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="lista">
        <span>Sombras</span>
        <select value={quality.sombras} onChange={(e) => set({ sombras: Number(e.target.value) })}>
          {SHADOW_PRESETS.map((preset, i) => (
            <option key={preset.nombre} value={i}>
              {preset.nombre}
            </option>
          ))}
        </select>
      </label>
      <label className="lista">
        <span>Hierba y flores</span>
        <select value={quality.detalle} onChange={(e) => set({ detalle: Number(e.target.value) })}>
          <option value={0}>Ninguna</option>
          <option value={0.6}>Normal</option>
          <option value={1}>Mucha</option>
        </select>
      </label>
      <label className="lista">
        <span>Resolución máxima</span>
        <select value={quality.lineas} onChange={(e) => set({ lineas: Number(e.target.value) })}>
          <option value={720}>720 líneas</option>
          <option value={900}>900 líneas</option>
          <option value={1080}>1080 líneas</option>
          <option value={1440}>1440 líneas</option>
          <option value={2160}>2160 líneas (4K)</option>
        </select>
      </label>
      {EFFECTS.map(([key, label, help]) => (
        <label key={key} className="interruptor">
          <input type="checkbox" checked={quality[key]} onChange={(e) => set({ [key]: e.target.checked })} />
          <span>
            {label}
            <small>{help}</small>
          </span>
        </label>
      ))}
    </>
  )
}
