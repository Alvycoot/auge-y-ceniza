import type { Engine } from '../app/engine.ts'
import type { KeyMap } from '../app/keys.ts'
import type { Match } from '../app/match.ts'
import { GROUPS } from '../app/selection.ts'
import unidades from '../data/unidades.json'
import { UNIT_TYPES } from '../sim/units.ts'
import { UnitIcon } from './icons.tsx'
import { Key } from './Key.tsx'
import { PLAYER_COLORS } from './players.ts'

const NUMBERS = Array.from({ length: GROUPS }, (_, i) => i + 1)
const SIDES = ['arriba', 'izquierda', 'abajo', 'derecha'] as const

/** Lo que hay elegido, sus órdenes y los grupos guardados. */
export function SelectionPanel({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  const { selection, selected, watching } = match
  const saved = NUMBERS.filter((n) => selection.group(n).length > 0)
  const free = NUMBERS.find((n) => selection.group(n).length === 0)
  const kinds = match.countTypes(selected)
  const typeOf = (id: number) => UNIT_TYPES[match.units.data.Unit.type[id]!]!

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
      <div className="panel elegidas" data-panel>
        {selected.length === 0 ? (
          <p className="vacio">
            Arrastra un recuadro sobre tus tropas para elegirlas
            {keys.todas[0] && (
              <>
                , o pulsa <Key code={keys.todas[0]} /> para elegirlas a todas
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
            {watching ? (
              <p className="rival">
                <i style={{ background: PLAYER_COLORS[match.units.data.Unit.player[selected[0]!]!]!.hex }} />
                Es de otro bando: solo puedes mirarlo.
              </p>
            ) : (
              <div className="ordenes">
                <p>
                  Clic derecho para mandar{selected.length === 1 ? 'lo' : 'los'} a un sitio.
                </p>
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
          </>
        )}
      </div>
    </section>
  )
}

const isGroup = (group: readonly number[], selected: readonly number[]) => group.length === selected.length && group.every((id, i) => id === selected[i])
