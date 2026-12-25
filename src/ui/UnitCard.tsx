import type { Engine } from '../app/engine.ts'
import type { Match } from '../app/match.ts'
import { matchupOf } from '../app/matchups.ts'
import { listOf, resourceName } from '../app/messages.ts'
import { figuresOf, figuresOfBuilding, lifeOf, type Figure } from '../app/sheet.ts'
import { loadsOf, workOf } from '../app/work.ts'
import recursos from '../data/recursos.json'
import unidades from '../data/unidades.json'
import type { BuildingType } from '../sim/economy/rules.ts'
import { RESOURCES } from '../sim/map/types.ts'
import { UNIT_TYPES, type UnitType } from '../sim/units.ts'
import { Blazon } from './Blazon.tsx'
import { ResourceIcon, Sign, UnitIcon } from './icons.tsx'
import { healthOf, Life } from './Life.tsx'
import { usePulse } from './use-match.ts'

interface Props {
  engine: Engine
  match: Match
  ids: readonly number[]
}

const plurals = (types: readonly UnitType[]) => types.map((type) => unidades[type].plural.toLowerCase())

/** Contra qué es bueno, entre lo que puede encontrarse enfrente: «jinetes», «edificios»… */
export function strongAgainst(type: UnitType, foes: readonly UnitType[]): string {
  const { strong, breaker } = matchupOf(type, foes)
  return listOf([...plurals(strong), ...(breaker ? ['edificios'] : [])])
}

/** La vida que suman unas tropas. */
export function TotalLife({ engine, match, ids }: Props) {
  usePulse(engine, () => String(lifeOf(match.units, ids).now))
  return <Life {...lifeOf(match.units, ids)} />
}

/** Una tropa, o varias iguales: quién es y la vida que le queda. */
export function Identity({ engine, match, ids, type }: Props & { type: UnitType }) {
  const { nombre, plural, descripcion } = unidades[type]
  return (
    <div className="identidad" title={descripcion}>
      <UnitIcon type={type} />
      <h2>
        {match.watching && <Blazon side={match.sides[match.units.data.Unit.player[ids[0]!]!]!} />}
        {ids.length === 1 ? nombre : `${ids.length} ${plural.toLowerCase()}`}
      </h2>
      <TotalLife engine={engine} match={match} ids={ids} />
    </div>
  )
}

/** Varias tropas distintas, contadas por tipos, cada uno con la vida que le queda. Un clic se queda solo con uno. */
export function Types({ engine, match, ids }: Props) {
  const { type: typeOf } = match.units.data.Unit
  const kinds = match.countTypes(ids).map(({ type, count }) => ({ type, count, own: ids.filter((id) => UNIT_TYPES[typeOf[id]!] === type) }))
  const partOf = (own: readonly number[]) => {
    const { now, whole } = lifeOf(match.units, own)
    return now / whole
  }
  usePulse(engine, () => kinds.map(({ own }) => partOf(own).toFixed(2)).join())
  return (
    <ul className="tipos-elegidos">
      {kinds.map(({ type, count, own }) => {
        const part = partOf(own)
        return (
          <li key={type}>
            <button
              type="button"
              title={`Quedarse solo con ${unidades[type].plural.toLowerCase()}. Con mayúsculas, quitarlos.`}
              onClick={(e) => match.selection.set(e.shiftKey ? ids.filter((id) => !own.includes(id)) : own)}
            >
              <UnitIcon type={type} />
              <strong>{count}</strong>
              <span>{count === 1 ? unidades[type].nombre : unidades[type].plural}</span>
              <i data-estado={healthOf(part)} style={{ width: `${part * 100}%` }} />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

/** De quien vive de otra cosa no interesa tanto cómo pelea. */
const MINOR = ['cadencia', 'alcance']

/** Las cifras de un tipo de tropa. Con `brief`, solo el dibujo y el número de las principales. */
export function Figures({ match, ids: [id], brief = false }: Omit<Props, 'engine'> & { brief?: boolean }) {
  const { type, player } = match.units.data.Unit
  const figures = figuresOf(match.economy.players[player[id!]!]!.traits, type[id!]!)
  return <Row figures={brief ? figures.filter(({ id: figure }) => !MINOR.includes(figure)) : figures} brief={brief} />
}

/** Las de un edificio que dispara. De los demás no enseña nada. */
export function BuildingFigures({ type }: { type: BuildingType }) {
  const figures = figuresOfBuilding(type)
  return figures.length > 0 && <Row figures={figures} />
}

/** Unas cifras seguidas. Al pasar el cursor por cada una se lee lo que quiere decir. */
function Row({ figures, brief = false }: { figures: readonly Figure[]; brief?: boolean }) {
  return (
    <dl className="cifras" data-breves={brief || undefined}>
      {figures.map(({ id, name, value, means, boost }) => (
        <div key={id} data-mejor={boost && ''} title={`${brief ? `${name} ${value}. ` : ''}${means}${boost ? ` Ya cuenta «${boost}», una ventaja de su civilización.` : ''}`}>
          <dt>
            <Sign name={id} />
            <span>{name}</span>
          </dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A quién gana y quién le gana. */
export function Matchups({ match, ids: [id] }: Omit<Props, 'engine'>) {
  const { type, player } = match.units.data.Unit
  const own = UNIT_TYPES[type[id!]!]!
  const foes = match.foesOf(player[id!]!)
  const strong = strongAgainst(own, foes)
  const { weak } = matchupOf(own, foes)
  return (
    <>
      {strong && (
        <>
          Fuerte contra <strong>{strong}</strong>.{' '}
        </>
      )}
      {weak.length > 0 && (
        <>
          Débil ante <strong>{listOf(plurals(weak))}</strong>.{' '}
        </>
      )}
    </>
  )
}

/** Lo que llevan encima unos aldeanos y lo que les cabe, por recursos. Si es uno solo, también lo que está haciendo. */
export function Loads({ engine, match, ids }: Props) {
  const [first, ...others] = ids
  const work = () => (others.length === 0 ? workOf(match, first!) : null)
  usePulse(engine, () => [work(), ...loadsOf(match, ids).flatMap(Object.values)].join())
  return (
    <ul className="carga" aria-label={others.length === 0 ? 'Lo que lleva encima' : 'Lo que llevan encima'}>
      {loadsOf(match, ids).map(({ kind, load, room }) => {
        const id = RESOURCES[kind]
        return (
          <li key={kind} title={`${others.length === 0 ? 'Lleva' : 'Llevan'} ${id && load ? `${load} de ${resourceName(id)}` : 'las manos vacías'} y ${others.length === 0 ? 'le' : 'les'} caben ${room}.`}>
            <span>{work() ?? (id ? recursos.tipos[id].nombre : 'Carga')}</span>
            <strong>
              {id ? <ResourceIcon id={id} /> : <Sign name="carga" />}
              {load} / {room}
            </strong>
            <i style={{ width: `${(load / room) * 100}%` }} />
          </li>
        )
      })}
    </ul>
  )
}
