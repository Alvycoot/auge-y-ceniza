import { useEffect, useState, useSyncExternalStore } from 'react'
import edificios from '../data/edificios.json'
import unidades from '../data/unidades.json'
import { inkOn, PALETTE } from '../app/colors.ts'
import { matchupOf } from '../app/matchups.ts'
import { listOf } from '../app/messages.ts'
import type { Music, Sound } from '../app/music.ts'
import { ownerOf, sideName, type Choice, type Side } from '../app/sides.ts'
import { CIV_IDS, CIVS, traitsOf, UNIQUE, type CivId } from '../sim/civs.ts'
import { AGES, BUILDING_TYPES } from '../sim/economy/rules.ts'
import { ARMED, UNIT_STATS, UNIT_TYPES, type UnitType } from '../sim/units.ts'
import { Scale } from './fields.tsx'
import { CivIcon, Sign, UnitIcon } from './icons.tsx'
import { percentText } from './texts.ts'

interface Props {
  choices: readonly Choice[]
  sides: readonly Side[]
  /** El bando que se está cambiando. */
  focus: number
  onFocus(player: number): void
  onChoices(choices: Choice[]): void
}

/** Elige la civilización y los colores de cada bando. */
export function SidesControls({ choices, sides, focus, onFocus, onChoices }: Props) {
  const choice = choices[focus]!
  const side = sides[focus]!
  const change = (part: Partial<Choice>) => onChoices(choices.map((one, player) => (player === focus ? { ...one, ...part } : one)))
  /** De quién es ya un color casi igual, o `null` si se puede usar. */
  const clash = (color: string): string | null => {
    const owner = ownerOf(color, focus, choices, sides)
    return owner < 0 ? null : owner === 0 ? 'el tuyo' : `el de ${sideName(owner, sides.length)}`
  }
  return (
    <>
      <fieldset>
        <legend>Bando</legend>
        <div className="rejilla-tipos seguidos">
          {sides.map((one, player) => (
            <label key={player} className="tipo" title={CIVS[one.civ].nombre}>
              <input type="radio" name="bando" checked={player === focus} onChange={() => onFocus(player)} />
              <span className="escudo" style={{ background: one.primary, borderColor: one.secondary, color: inkOn(one.primary) }}>
                <CivIcon civ={one.civ} />
              </span>
              <span>{sideName(player, sides.length)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Civilización</legend>
        <div className="rejilla-tipos seguidos">
          {[...CIV_IDS, 'azar' as const].map((civ) => (
            <label key={civ} className="tipo">
              <input type="radio" name="civilizacion" checked={choice.civ === civ} onChange={() => change({ civ })} />
              <CivIcon civ={civ} />
              <span>{civ === 'azar' ? 'Al azar' : CIVS[civ].nombre}</span>
            </label>
          ))}
        </div>
        <p className="nota">{choice.civ === 'azar' ? `En este mapa tocan los ${CIVS[side.civ].nombre.toLowerCase()}.` : CIVS[choice.civ].descripcion}</p>
      </fieldset>
      {/* Cada bando empieza con los avisos en blanco. */}
      <div className="par-colores" key={focus}>
        <ColorField name="principal" legend="Color principal" value={side.primary} clash={clash} onChange={(primary) => change({ primary })} />
        <ColorField name="secundario" legend="Color secundario" value={side.secondary} onChange={(secondary) => change({ secondary })} />
      </div>
      <button type="button" onClick={() => change({ primary: null, secondary: null })} disabled={!choice.primary && !choice.secondary}>
        Volver a los colores de su pueblo
      </button>
    </>
  )
}

function ColorField({ name, legend, value, clash = () => null, onChange }: { name: string; legend: string; value: string; clash?(color: string): string | null; onChange(color: string): void }) {
  // Un color que no se puede usar se queda en el selector, pero no llega al bando.
  const [refused, setRefused] = useState<string | null>(null)
  const swatch = PALETTE.find(({ color }) => color === value)
  const owner = refused && clash(refused)
  const pick = (color: string) => {
    const free = clash(color) === null
    setRefused(free ? null : color)
    if (free) onChange(color)
  }
  return (
    <fieldset className="colores">
      <legend>{legend}</legend>
      <div className="paleta">
        {PALETTE.map(({ nombre, color }) => {
          const taken = clash(color)
          return (
            <label key={color} title={taken ? `${nombre}: casi igual que ${taken}` : nombre} style={{ background: color }}>
              <input type="radio" name={name} checked={color === value} disabled={taken !== null} aria-label={nombre} onChange={() => pick(color)} />
            </label>
          )
        })}
        <label className="libre" data-puesto={!swatch || undefined} style={swatch ? undefined : { background: value }}>
          <input type="color" value={refused ?? value} aria-label={`${legend}: otro`} onChange={(e) => pick(e.target.value)} />
          <span>Otro…</span>
        </label>
      </div>
      <p className="nota" role="status" data-aviso={owner ? true : undefined}>
        {owner ? `Ese es casi igual que ${owner}: prueba otro.` : (swatch?.nombre ?? 'A tu gusto')}
      </p>
    </fieldset>
  )
}

/** Lo que tiene de especial una civilización. */
export function CivCard({ civ, ...sound }: { civ: CivId } & Listening) {
  const { nombre, ventajas } = CIVS[civ]
  return (
    <div className="civilizacion">
      <header>
        <CivIcon civ={civ} />
        <h2>{nombre}</h2>
      </header>
      <h3>Ventajas</h3>
      <dl>
        {ventajas.map((ventaja) => (
          <div key={ventaja.nombre}>
            <dt>{ventaja.nombre}</dt>
            <dd>{percentText(ventaja.descripcion)}</dd>
          </div>
        ))}
      </dl>
      <h3>Unidad propia</h3>
      <UniqueUnit civ={civ} />
      <h3>Música</h3>
      <Listen civ={civ} {...sound} />
    </div>
  )
}

interface Listening {
  music: Music
  sound: Sound
  onSound(sound: Sound): void
}

/** Para oír la pieza de una civilización. Si se cambia de civilización, sigue con la suya. */
function Listen({ civ, music, sound, onSound }: { civ: CivId } & Listening) {
  const playing = useSyncExternalStore(music.subscribe, () => music.civ)
  useEffect(() => {
    if (music.civ) music.play(civ, false)
  }, [music, civ])
  const listen = () => {
    // Quien la pide quiere oírla, aunque antes la hubiera callado.
    if (sound.silencio || sound.musica === 0) onSound({ ...sound, musica: sound.musica || 60, silencio: false })
    music.play(civ, false)
  }
  return (
    <div className="escucha">
      <p>{CIVS[civ].musica}</p>
      <button type="button" onClick={playing ? () => music.stop() : listen}>
        <Sign name={playing ? 'parar' : 'sonido'} />
        {playing ? 'Parar la música' : 'Escuchar su música'}
      </button>
      {playing && <Scale label="Volumen" low="Nada" high="Fuerte" value={sound.musica} onChange={(musica) => onSound({ ...sound, musica, silencio: false })} />}
    </div>
  )
}

/** Las tropas que puede tener enfrente cualquiera: las de las tres civilizaciones. */
const ANYONE: readonly UnitType[] = UNIT_TYPES.filter((_, k) => ARMED[k] && CIV_IDS.some((civ) => Object.values(traitsOf(civ).trains).some((units) => units.includes(k))))

function UniqueUnit({ civ }: { civ: CivId }) {
  const type = UNIQUE[civ]
  const index = UNIT_TYPES.indexOf(type)
  const { nombre, descripcion } = unidades[type]
  const place = BUILDING_TYPES.find((building) => traitsOf(civ).trains[building].includes(index))!
  const plurals = (types: readonly UnitType[]) => listOf(types.map((one) => unidades[one].plural.toLowerCase()))
  const { strong, weak } = matchupOf(type, ANYONE)
  return (
    <div className="unica">
      <UnitIcon type={type} />
      <div>
        <strong>{nombre}</strong>
        <p>{descripcion}</p>
        <p className="nota">
          Se entrena en: {edificios[place].nombre.toLowerCase()}, desde la {AGES[UNIT_STATS[index]!.edad]!.nombre}.
          {strong.length > 0 && ` Fuerte contra ${plurals(strong)}.`}
          {weak.length > 0 && ` Débil ante ${plurals(weak)}.`}
        </p>
      </div>
    </div>
  )
}
