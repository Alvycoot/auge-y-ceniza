import type { Engine } from '../app/engine.ts'
import type { KeyMap } from '../app/keys.ts'
import type { Match } from '../app/match.ts'
import { GROUPS } from '../app/selection.ts'
import { describeWork } from '../app/work.ts'
import { CIVIL, UNIT_TYPES } from '../sim/units.ts'
import { BuildingPanel } from './BuildingPanel.tsx'
import { BuildingsPanel } from './BuildingsPanel.tsx'
import { BuildMenu } from './BuildMenu.tsx'
import { Key } from './Key.tsx'
import { Figures, Identity, Loads, Matchups, TotalLife, Types } from './UnitCard.tsx'
import { useClickMode, usePulse } from './use-match.ts'

const NUMBERS = Array.from({ length: GROUPS }, (_, i) => i + 1)
const SIDES = ['arriba', 'izquierda', 'abajo', 'derecha'] as const

/** Lo que hay elegido, sus órdenes y los grupos guardados. */
export function SelectionPanel({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  const { selection, selected, chosen, builders } = match
  const saved = NUMBERS.filter((n) => selection.group(n).length > 0)

  return (
    <section className="tropas" aria-label="Tropas elegidas">
      {saved.length > 0 && (
        <ul className="grupos" data-panel aria-label="Grupos guardados">
          {saved.map((n) => (
            <li key={n}>
              <button
                type="button"
                title={`Elegir el grupo ${n}. Con doble clic, ir a él.`}
                aria-pressed={isGroup(selection.group(n), selected)}
                onClick={(e) => engine.commander.useGroup(n, e)}
              >
                <strong>{n}</strong> {selection.group(n).length}
              </button>
            </li>
          ))}
        </ul>
      )}
      {chosen.length > 1 ? <BuildingsPanel engine={engine} match={match} buildings={chosen} keys={keys} /> : chosen[0] ? <BuildingPanel engine={engine} match={match} building={chosen[0]} keys={keys} /> : null}
      <div className="panel elegidas" data-panel hidden={chosen.length > 0}>
        {match.outcome === 'pierde' ? (
          <p className="vacio">{match.mission ? 'La misión se ha perdido' : 'Tu bando ha caído'}. Puedes recorrer el mapa y ver cómo sigue la partida.</p>
        ) : selected.length === 0 ? (
          <p className="vacio">
            Arrastra un recuadro sobre {match.home?.building ? 'tus aldeanos' : 'tu gente'} para elegirlos, o pulsa en un edificio
            {keys.base[0] && (
              <>
                ; con <Key code={keys.base[0]} /> vas {match.home?.building ? 'a tu centro urbano' : 'donde está tu gente'}
              </>
            )}
            . La vista se mueve{' '}
            {SIDES.some((side) => keys[side][0]) && (
              <>
                con{' '}
                {SIDES.map((side) => (
                  <Key key={side} code={keys[side][0]} />
                ))}{' '}
                o{' '}
              </>
            )}
            llevando el cursor al borde.
          </p>
        ) : builders.length > 0 ? (
          <Villagers engine={engine} match={match} keys={keys} />
        ) : (
          <Troops engine={engine} match={match} keys={keys} />
        )}
      </div>
    </section>
  )
}

/** El tipo de unas unidades si son todas iguales, o `null`. */
function onlyType({ units }: Match, ids: readonly number[]) {
  const { type } = units.data.Unit
  return ids.every((id) => type[id] === type[ids[0]!]) ? UNIT_TYPES[type[ids[0]!]!]! : null
}

/** Ni los aldeanos ni las carretas pelean. */
const isArmed = ({ units, selected }: Match) => selected.some((id) => !CIVIL[units.data.Unit.type[id]!])

interface Props {
  engine: Engine
  match: Match
  keys: KeyMap
}

/** La tropa elegida, propia o de otro bando: su vida, sus cifras y sus órdenes. */
function Troops({ engine, match, keys }: Props) {
  const { selected, watching } = match
  const type = onlyType(match, selected)
  return (
    <>
      {!type && <Types engine={engine} match={match} ids={selected} />}
      <div className="encabezado">
        {type ? <Identity engine={engine} match={match} ids={selected} type={type} /> : <TotalLife engine={engine} match={match} ids={selected} />}
        {!watching && <Orders engine={engine} match={match} keys={keys} />}
      </div>
      {type && <Figures match={match} ids={selected} />}
      <p className="nota">
        {type && <Matchups match={match} ids={selected} />}
        {watching ? 'De otro bando: solo puedes mirarlo.' : <March engine={engine} match={match} />}
      </p>
    </>
  )
}

/** Los aldeanos elegidos, solos o con más gente: qué hacen, qué llevan encima y lo que pueden construir. */
function Villagers({ engine, match, keys }: Props) {
  const { selected, builders } = match
  const type = onlyType(match, selected)
  return (
    <>
      <div className="encabezado">
        {type ? <Identity engine={engine} match={match} ids={selected} type={type} /> : <Types engine={engine} match={match} ids={selected} />}
        <Loads engine={engine} match={match} ids={builders} />
        {selected.length === 1 && <Figures match={match} ids={selected} brief />}
        <Orders engine={engine} match={match} keys={keys} />
      </div>
      <Work engine={engine} match={match} ids={builders} />
      <BuildMenu engine={engine} match={match} keys={keys} />
    </>
  )
}

/** Los botones de lo que se puede mandar a cualquiera. */
function Orders({ engine, match, keys }: Props) {
  const free = NUMBERS.find((n) => match.selection.group(n).length === 0)
  return (
    <div className="ordenes">
      {isArmed(match) && <Assault engine={engine} code={match.builders.length ? undefined : keys.atacar[0]} />}
      <button type="button" onClick={() => match.stop()}>
        Parar <Key code={keys.parar[0]} />
      </button>
      {free && (
        <button type="button" title={`Guardar lo elegido como el grupo ${free}: después lo vuelves a elegir pulsando el ${free}.`} onClick={() => match.saveGroup(free)}>
          Grupo <kbd>Ctrl</kbd>
          <kbd>{free}</kbd>
        </button>
      )}
    </div>
  )
}

/** Cómo mandar a la tropa elegida, o que por ahora no se puede. */
function March({ engine, match }: Omit<Props, 'keys'>) {
  usePulse(engine, () => `${match.isStuck} ${match.route.stops.length}`)
  if (match.isStuck) return <>Por ahora no se {match.selected.length === 1 ? 'puede' : 'pueden'} mover de aquí.</>
  if (match.route.stops.length > 1) return <Ahead count={match.route.stops.length} />
  return (
    <>
      Clic derecho para {isArmed(match) ? 'ir o atacar' : 'ir a un sitio'}. <Later count={match.selected.length} />
    </>
  )
}

/** Que con mayúsculas una orden no borra las de antes. */
function Later({ count }: { count: number }) {
  return (
    <>
      Con <kbd>Mayús</kbd> se suma a lo que ya {count === 1 ? 'tenga' : 'tengan'} mandado.
    </>
  )
}

/** Las órdenes en fila que les quedan, y cómo cambiar de idea. */
function Ahead({ count }: { count: number }) {
  return (
    <>
      Quedan {count} órdenes en fila. Una sin <kbd>Mayús</kbd> las borra.
    </>
  )
}

/** Avanzar peleando con lo que salga al paso. Después hay que decir hacia dónde. */
function Assault({ engine, code }: { engine: Engine; code: string | undefined }) {
  const aiming = useClickMode(engine) === 'atacar'
  return (
    <button type="button" aria-pressed={aiming} title="Avanzan hacia donde digas y atacan todo lo que encuentren. Con Mayús puedes señalar varios sitios" onClick={() => engine.commander.aim(!aiming)}>
      {aiming ? 'Pulsa en el mapa' : 'Avanzar atacando'} <Key code={code} />
    </button>
  )
}

/** Qué hacen los aldeanos elegidos, si son varios; y si alguno no hace nada, cómo ponerlo a trabajar. */
function Work({ engine, match, ids }: { engine: Engine; match: Match; ids: readonly number[] }) {
  const idle = () => ids.some((id) => match.idle.includes(id))
  usePulse(engine, () => `${describeWork(match, ids)} ${idle()} ${match.route.stops.length}`)
  const { length: ahead } = match.route.stops
  if (ids.length === 1 && !idle() && ahead < 2) return null
  return (
    <p className="nota">
      {ids.length > 1 && <strong>{describeWork(match, ids)}. </strong>}
      {ahead > 1 ? (
        <Ahead count={ahead} />
      ) : (
        idle() && (
          <>
            Clic derecho en un recurso o en una obra. <Later count={ids.length} />
          </>
        )
      )}
    </p>
  )
}

const isGroup = (group: readonly number[], selected: readonly number[]) => group.length === selected.length && group.every((id, i) => id === selected[i])
