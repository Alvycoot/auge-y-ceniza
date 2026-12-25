import { BATCH, TRAINING } from '../app/commander.ts'
import type { Engine } from '../app/engine.ts'
import type { KeyMap } from '../app/keys.ts'
import type { Match } from '../app/match.ts'
import { refusalText, trainingText } from '../app/messages.ts'
import { PLAYER } from '../app/sides.ts'
import unidades from '../data/unidades.json'
import type { Building } from '../sim/economy/buildings.ts'
import { ADVANCE, AGE_COST, AGES, BUILDINGS, isWalkable, queueTicks, UNIT_COST, type BuildingType } from '../sim/economy/rules.ts'
import { UNIT_STATS, UNIT_TYPES } from '../sim/units.ts'
import { Blazon } from './Blazon.tsx'
import { Cost, NeedsAge } from './Cost.tsx'
import { BuildingIcon, Sign, UnitIcon } from './icons.tsx'
import { Key } from './Key.tsx'
import { Life } from './Life.tsx'
import { BuildingFigures, strongAgainst } from './UnitCard.tsx'
import { usePulse } from './use-match.ts'
import { useSure } from './use-sure.ts'

interface Props {
  engine: Engine
  match: Match
  building: Building
  keys: KeyMap
}

export const percent = (part: number, whole: number) => Math.min(100, Math.floor((part / whole) * 100))
export const NO_ROOM = 'No hay sitio para nadie más: construye casas.'
/** Lo primero de la cola no puede empezar porque no cabe más gente. Lo encargado con el tiempo parado todavía no lo ha intentado. */
export const isBlocked = ({ started, queue: [first] }: Building) => !started && first !== undefined && first !== ADVANCE

/** Cómo se llama algo de una cola: una tropa, varias o el paso de edad. */
export const itemName = (item: number, age: number, count = 1): string => (item === ADVANCE ? AGES[age + 1]!.nombre : unidades[UNIT_TYPES[item]!][count === 1 ? 'nombre' : 'plural'])
export const QueueIcon = ({ item }: { item: number }) => (item === ADVANCE ? <Sign name="edad" /> : <UnitIcon type={UNIT_TYPES[item]!} />)

/** El edificio elegido: su obra, cómo dispara, lo que entrena y su cola. */
export function BuildingPanel({ engine, match, building, keys }: Props) {
  const { me } = match
  const { type, player, done, work, effort } = building
  const { nombre, descripcion, entrena } = BUILDINGS[type]
  /** ¿Hay más como este? Entonces se les puede mandar a la vez. */
  const twins = () => done && match.joins(building.id, type) && match.buildings.all.some(({ id }) => id !== building.id && match.joins(id, type))
  usePulse(engine, () => {
    const { stock, age, advancing } = match.me
    return [twins(), building.done, percent(building.work, building.effort), match.queueOf(building).join('/'), building.started, Math.ceil(building.health), Math.floor(building.spent / 3), building.farmer >= 0, building.rally !== null, ...stock, age, advancing].join()
  })
  const own = player === PLAYER

  return (
    <div className="panel elegidas edificio" data-panel>
      <header>
        <BuildingIcon type={type} />
        <h2>{nombre}</h2>
        {done && <Life now={building.health} whole={building.strength} />}
        {own && <Demolish key={building.id} match={match} done={done} />}
      </header>
      {done && <BuildingFigures type={type} />}
      {!own ? (
        <p className="rival">
          <Blazon side={match.sides[player]!} />
          Es de otro bando: solo puedes mirarlo.
        </p>
      ) : !done ? (
        <>
          <Bar value={percent(work, effort)} label="Obra" />
          <p className="nota">En obras. Avanza más deprisa cuantos más aldeanos la levanten: elígelos y haz clic derecho sobre ella.</p>
        </>
      ) : (
        <>
          <p className="nota">{isWalkable(type) ? (building.farmer >= 0 ? 'Un aldeano lo está trabajando.' : 'No lo trabaja nadie: elige a un aldeano y haz clic derecho aquí.') : descripcion}</p>
          {entrena && (
            <p className="nota">
              {building.rally ? 'Lo que salga de aquí irá a la bandera.' : 'Clic derecho en el mapa, en un árbol o en una mina para elegir adónde irá lo que salga de aquí.'}
              {twins() && ' Con doble clic en el mapa eliges a la vez todos los edificios iguales que se vean.'}
            </p>
          )}
          {match.queueOf(building).length > 0 && <Queue match={match} building={building} age={me.age} />}
          {/* Abajo del todo: al crecer la cola, los botones no se mueven de donde se está pulsando. */}
          <Training match={match} type={type} keys={keys} />
        </>
      )}
    </div>
  )
}

/** Lo que se puede entrenar en lo que hay elegido, sea un edificio o varios. */
export function Training({ match, type, keys }: { match: Match; type: BuildingType; keys: KeyMap }) {
  const { me } = match
  const next = BUILDINGS[type].avanza ? AGES[me.age + 1] : undefined
  const units = me.traits.trains[type]
  if (units.length === 0 && !next) return null
  const waiting = match.refusesAdvance()
  const foes = match.foesOf(PLAYER)
  return (
    <ul className="entrenar">
      {units.map((k, place) => {
        const unit = UNIT_TYPES[k]!
        const refusal = match.refusesTraining(k)
        const why = refusal ? trainingText(refusal, me, k) : ''
        const strong = strongAgainst(unit, foes)
        const { edad, tope } = UNIT_STATS[k]!
        return (
          <li key={unit}>
            <button type="button" className="pieza" data-no={refusal ?? undefined} title={`${why ? `${why}. ` : ''}${unidades[unit].descripcion}${tope === undefined ? ` Con mayúsculas, ${BATCH} de una vez.` : ''}`} onClick={(e) => match.train(unit, e.shiftKey ? BATCH : 1)}>
              <UnitIcon type={unit} />
              <span className="nombre">Entrenar {unidades[unit].nombre.toLowerCase()}</span>
              {strong && <small>Contra {strong}</small>}
              {refusal === 'edad' ? <NeedsAge age={edad} /> : refusal === 'tope' ? <span className="coste">Ya tienes uno</span> : <Cost cost={UNIT_COST[k]!} stock={me.stock} />}
              <Key code={keys[TRAINING[place]!][0]} />
            </button>
          </li>
        )
      })}
      {next && (
        <li>
          <button type="button" className="pieza" data-no={waiting ?? undefined} title={waiting ? refusalText(waiting, me, AGE_COST[me.age + 1]!) : `Desbloquea edificios y tropas. Tarda ${next.tiempo} segundos.`} onClick={() => match.advanceAge()}>
            <Sign name="edad" />
            <span className="nombre">Pasar a la {next.nombre}</span>
            {me.advancing ? <span className="coste">En marcha</span> : <Cost cost={AGE_COST[me.age + 1]!} stock={me.stock} />}
            <Key code={keys.edad[0]} />
          </button>
        </li>
      )}
    </ul>
  )
}

/** Lo que está en marcha y lo que espera. Un clic lo quita y devuelve lo pagado. */
function Queue({ match, building, age }: { match: Match; building: Building; age: number }) {
  const { spent, started, queue: [first] } = building
  return (
    <div className="cola">
      <ol aria-label="En cola">
        {match.queueOf(building).map((item, slot) => {
          const name = itemName(item, age)
          return (
            // La posición es lo que distingue a dos iguales.
            <li key={slot}>
              <button type="button" title={`${name}. Pulsa para quitarlo y recuperar lo pagado.`} aria-label={`Quitar de la cola: ${name}`} onClick={() => match.cancel(building, slot)}>
                <QueueIcon item={item} />
              </button>
            </li>
          )
        })}
      </ol>
      {isBlocked(building) ? <p className="falta">{NO_ROOM}</p> : <Bar value={started ? percent(spent, queueTicks(first!, age)) : 0} label="Lo primero de la cola" />}
    </div>
  )
}

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <div className="progreso" role="progressbar" aria-label={label} aria-valuenow={value} aria-valuemin={0} aria-valuemax={100}>
      <i style={{ width: `${value}%` }} />
      <span>{value} %</span>
    </div>
  )
}

/** Derribar pide confirmación, porque no se puede deshacer. */
function Demolish({ match, done }: { match: Match; done: boolean }) {
  const [asking, ask] = useSure()
  if (!asking) {
    return (
      <button type="button" onClick={ask}>
        {done ? 'Derribar' : 'Cancelar la obra'}
      </button>
    )
  }
  return (
    <span className="confirmar">
      {done ? '¿Seguro? No se recupera nada.' : '¿Seguro? Se recupera lo que no se ha gastado.'}
      <button type="button" className="principal" onClick={() => match.demolish()}>
        {done ? 'Sí, derribar' : 'Sí, cancelar'}
      </button>
    </span>
  )
}
