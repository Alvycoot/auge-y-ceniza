import { useSyncExternalStore } from 'react'
import type { Engine } from '../app/engine.ts'
import type { KeyMap } from '../app/keys.ts'
import { PLAYER, type Match } from '../app/match.ts'
import { refusalText } from '../app/messages.ts'
import { BUILDING_COST, BUILDING_TYPES, BUILDINGS } from '../sim/economy/rules.ts'
import { Cost, NeedsAge } from './Cost.tsx'
import { BuildingIcon } from './icons.tsx'
import { Key } from './Key.tsx'
import { usePulse } from './use-match.ts'

/** Los edificios que pueden levantar los aldeanos elegidos. */
export function BuildMenu({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  const { me } = match
  usePulse(engine, () => [...me.stock, me.age].join())
  const placing = useSyncExternalStore(
    (listener) => {
      engine.commander.onPlacing = listener
      return () => {
        engine.commander.onPlacing = () => {}
      }
    },
    () => engine.commander.placing,
  )
  return (
    <div className="construir">
      <ul aria-label="Construir">
        {BUILDING_TYPES.map((type) => {
          const { nombre, descripcion, edad } = BUILDINGS[type]
          const refusal = match.economy.refusesBuilding(PLAYER, type)
          const why = refusal ? refusalText(refusal, me, BUILDING_COST[type], edad) : ''
          return (
            <li key={type}>
              <button
                type="button"
                className="pieza"
                aria-pressed={placing === type}
                data-no={refusal ?? undefined}
                title={why ? `${descripcion} ${why}.` : descripcion}
                onClick={() => engine.commander.place(placing === type ? null : type)}
              >
                <BuildingIcon type={type} />
                <span className="nombre">{nombre}</span>
                {refusal === 'edad' ? <NeedsAge age={edad} /> : <Cost cost={BUILDING_COST[type]} stock={me.stock} />}
                <Key code={keys[type][0]} />
              </button>
            </li>
          )
        })}
      </ul>
      {placing && (
        <p className="nota">
          {BUILDINGS[placing].nombre}: clic izquierdo donde quieras construir, o con <kbd>Mayús</kbd> para poner varios seguidos. Clic derecho para dejarlo.
        </p>
      )}
    </div>
  )
}
