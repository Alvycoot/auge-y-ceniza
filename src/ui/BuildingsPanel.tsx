import type { Engine } from '../app/engine.ts'
import type { KeyMap } from '../app/keys.ts'
import type { Match } from '../app/match.ts'
import { listOf } from '../app/messages.ts'
import recursos from '../data/recursos.json'
import type { Building } from '../sim/economy/buildings.ts'
import { ADVANCE, BUILDINGS, isWalkable, queueTicks, type BuildingType } from '../sim/economy/rules.ts'
import { isBlocked, itemName, NO_ROOM, percent, QueueIcon, Training } from './BuildingPanel.tsx'
import { BuildingIcon } from './icons.tsx'
import { Life } from './Life.tsx'
import { usePulse } from './use-match.ts'

/** Varios edificios iguales elegidos a la vez. Lo que se pide se reparte entre todos. */
export function BuildingsPanel({ engine, match, buildings, keys }: { engine: Engine; match: Match; buildings: readonly Building[]; keys: KeyMap }) {
  const { type } = buildings[0]!
  const { plural, entrena, arma } = BUILDINGS[type]
  usePulse(engine, () => {
    const { stock, age, advancing } = match.me
    const each = buildings.map((one) => [match.queueOf(one).join('/'), one.started, Math.ceil(one.health), Math.floor(one.spent / 3), one.farmer >= 0, one.rally?.x, one.rally?.y].join(':'))
    return [...each, ...stock, age, advancing].join()
  })
  const now = buildings.reduce((sum, { health }) => sum + health, 0)
  const whole = buildings.reduce((sum, { strength }) => sum + strength, 0)
  /** ¿Va todo al mismo sitio? */
  const shared = match.rallies.length === 1 && buildings.every(({ rally }) => rally)

  return (
    <div className="panel elegidas edificio" data-panel>
      <header>
        <BuildingIcon type={type} />
        <h2>
          {buildings.length} {plural.toLowerCase()}
        </h2>
      </header>
      {(now < whole || arma) && <Life now={now} whole={whole} />}
      {entrena ? (
        <>
          <p className="nota">
            Lo que pidas se reparte: cada encargo va al edificio que antes quede libre.{' '}
            {shared ? 'Lo que salga de todos irá a la bandera.' : 'Clic derecho en el mapa, en un árbol o en una mina para elegir adónde irá lo que salga de todos.'}
          </p>
          {buildings.some(isBlocked) && <p className="falta">{NO_ROOM}</p>}
          <div className="reparto">
            <ul className="turnos" aria-label="Lo que hace cada uno">
              {buildings.map((building, k) => (
                <Turn key={building.id} match={match} building={building} place={k + 1} />
              ))}
            </ul>
            <Total match={match} buildings={buildings} />
          </div>
          <Training match={match} type={type} keys={keys} />
        </>
      ) : (
        <Together type={type} buildings={buildings} />
      )}
    </div>
  )
}

/** Lo que tiene entre manos uno de los edificios y lo que le espera. Un clic se queda solo con él. */
function Turn({ match, building, place }: { match: Match; building: Building; place: number }) {
  const { selection, me } = match
  const { type, started, spent, queue } = building
  const line = match.queueOf(building)
  const [first] = line
  // Lo encargado con el tiempo parado todavía no ha empezado.
  const done = started && first === queue[0] ? percent(spent, queueTicks(first!, me.age)) : 0
  const doing = first === undefined ? 'sin nada en marcha' : `en marcha, ${itemName(first, me.age).toLowerCase()}, ${done} %`
  const title = `${BUILDINGS[type].nombre} ${place}: ${doing}${line.length > 1 ? `; en cola, ${line.length - 1} más` : ''}`
  return (
    <li>
      <button
        type="button"
        data-libre={first === undefined || undefined}
        data-no={isBlocked(building) || undefined}
        title={`${title}. Pulsa para quedarte solo con este edificio; con mayúsculas, para quitarlo.`}
        aria-label={title}
        onClick={(e) => (e.shiftKey ? selection.toggleBuilding(building.id) : selection.setBuildings([building.id]))}
      >
        {first === undefined ? <BuildingIcon type={type} /> : <QueueIcon item={first} />}
        {line.length > 1 && <strong>{line.length}</strong>}
        <i style={{ width: `${done}%` }} />
      </button>
    </li>
  )
}

/** Lo que hay encargado entre todos, sumado. Un clic quita lo último de ese tipo. */
function Total({ match, buildings }: { match: Match; buildings: readonly Building[] }) {
  const { age } = match.me
  const counts = new Map<number, number>()
  for (const item of buildings.flatMap((building) => match.queueOf(building))) counts.set(item, (counts.get(item) ?? 0) + 1)
  if (counts.size === 0) return null
  return (
    <div className="cola junta">
      <span>En total</span>
      <ul aria-label="En cola entre todos">
        {[...counts]
          .sort(([a], [b]) => a - b)
          .map(([item, count]) => {
            const name = itemName(item, age, count)
            return (
              <li key={item}>
                <button type="button" title={`${name}: ${count} en cola. Cada clic quita lo último y devuelve lo pagado.`} aria-label={`Quitar de la cola: ${name}, hay ${count}`} onClick={() => match.takeBack(item)}>
                  <QueueIcon item={item} />
                  {item !== ADVANCE && <strong>{count}</strong>}
                </button>
              </li>
            )
          })}
      </ul>
    </div>
  )
}

/** Para qué sirven entre todos los que no entrenan a nadie. */
function Together({ type, buildings }: { type: BuildingType; buildings: readonly Building[] }) {
  const { plazas, guarda } = BUILDINGS[type]
  if (isWalkable(type)) {
    const busy = buildings.filter(({ farmer }) => farmer >= 0).length
    return <p className="nota">{busy === buildings.length ? 'Hay un aldeano en cada uno.' : `Hay aldeanos en ${busy} de los ${buildings.length}. Para trabajar los demás, elige a otros y haz clic derecho en ellos.`}</p>
  }
  if (plazas) return <p className="nota">Dan sitio a {plazas * buildings.length} habitantes.</p>
  return guarda ? <p className="nota">Aquí se deja {listOf(guarda.map((id) => recursos.tipos[id].nombre.toLowerCase()))}.</p> : null
}
