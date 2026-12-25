import type { Engine } from '../app/engine.ts'
import type { KeyMap } from '../app/keys.ts'
import type { Match } from '../app/match.ts'
import { GROUPS } from '../app/selection.ts'
import unidades from '../data/unidades.json'
import { CIVIL, UNIT_TYPES } from '../sim/units.ts'
import { Blazon } from './Blazon.tsx'
import { BuildingPanel } from './BuildingPanel.tsx'
import { BuildingsPanel } from './BuildingsPanel.tsx'
import { BuildMenu } from './BuildMenu.tsx'
import { UnitIcon } from './icons.tsx'
import { Key } from './Key.tsx'
import { UnitFacts } from './UnitFacts.tsx'
import { useClickMode, usePulse } from './use-match.ts'

const NUMBERS = Array.from({ length: GROUPS }, (_, i) => i + 1)
const SIDES = ['arriba', 'izquierda', 'abajo', 'derecha'] as const

/** Lo que hay elegido, sus órdenes y los grupos guardados. */
export function SelectionPanel({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  const { selection, selected, watching, chosen, builders } = match
  const saved = NUMBERS.filter((n) => selection.group(n).length > 0)
  const free = NUMBERS.find((n) => selection.group(n).length === 0)
  const kinds = match.countTypes(selected)
  const typeOf = (id: number) => UNIT_TYPES[match.units.data.Unit.type[id]!]!
  /** Ni los aldeanos ni las carretas pelean. */
  const armed = selected.some((id) => !CIVIL[match.units.data.Unit.type[id]!])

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
        ) : (
          <>
            <div className="encabezado">
              <ul className="tipos-elegidos">
                {kinds.map(({ type, count }) => (
                  <li key={type}>
                    <button
                      type="button"
                      disabled={watching}
                      title={watching ? undefined : `Quedarse solo con ${unidades[type].plural.toLowerCase()}. Con mayúsculas, quitarlos.`}
                      onClick={(e) => selection.set(selected.filter((id) => (typeOf(id) === type) !== e.shiftKey))}
                    >
                      <UnitIcon type={type} />
                      <strong>{count}</strong>
                      <span>{count === 1 ? unidades[type].nombre : unidades[type].plural}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {!watching && (
                <div className="ordenes">
                  {armed && <Assault engine={engine} code={builders.length ? undefined : keys.atacar[0]} />}
                  <button type="button" onClick={() => match.stop()}>
                    Parar <Key code={keys.parar[0]} />
                  </button>
                  {free && (
                    <button type="button" onClick={() => match.saveGroup(free)}>
                      Guardar grupo <kbd>Ctrl</kbd>
                      <kbd>{free}</kbd>
                    </button>
                  )}
                </div>
              )}
            </div>
            {builders.length === 0 && <UnitFacts engine={engine} match={match} ids={selected} />}
            {watching ? (
              <p className="rival">
                <Blazon side={match.sides[match.units.data.Unit.player[selected[0]!]!]!} />
                Es de otro bando: solo puedes mirarlo.
              </p>
            ) : builders.length > 0 ? (
              <Work engine={engine} match={match} ids={builders} />
            ) : (
              <March engine={engine} match={match} armed={armed} />
            )}
            {builders.length > 0 && <BuildMenu engine={engine} match={match} keys={keys} />}
          </>
        )}
      </div>
    </section>
  )
}

/** Cómo mandar a la tropa elegida, o que por ahora no se puede. */
function March({ engine, match, armed }: { engine: Engine; match: Match; armed: boolean }) {
  usePulse(engine, () => String(match.isStuck))
  if (match.isStuck) return <p className="nota">Por ahora no se {match.selected.length === 1 ? 'puede' : 'pueden'} mover de aquí.</p>
  return (
    <p className="nota">
      Clic derecho para mandar{match.selected.length === 1 ? 'lo' : 'los'} a un sitio{armed && ', o sobre un rival para atacarlo'}.
    </p>
  )
}

/** Avanzar peleando con lo que salga al paso. Después hay que decir hacia dónde. */
function Assault({ engine, code }: { engine: Engine; code: string | undefined }) {
  const aiming = useClickMode(engine) === 'atacar'
  return (
    <button type="button" aria-pressed={aiming} title="Avanzan hacia donde digas y atacan todo lo que encuentren" onClick={() => engine.commander.aim(!aiming)}>
      {aiming ? 'Pulsa en el mapa' : 'Avanzar atacando'} <Key code={code} />
    </button>
  )
}

/** Qué hacen los aldeanos elegidos; si no hacen nada, cómo ponerlos a trabajar. */
function Work({ engine, match, ids }: { engine: Engine; match: Match; ids: readonly number[] }) {
  usePulse(engine, () => match.describeWork(ids))
  return (
    <p className="nota">
      <strong>{match.describeWork(ids)}.</strong> Clic derecho en un árbol, unas bayas, una mina o una obra para que {ids.length === 1 ? 'se ponga' : 'se pongan'} con ello.
    </p>
  )
}

const isGroup = (group: readonly number[], selected: readonly number[]) => group.length === selected.length && group.every((id, i) => id === selected[i])
