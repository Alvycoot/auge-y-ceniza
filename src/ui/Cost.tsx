import recursos from '../data/recursos.json'
import { AGES, type Bag } from '../sim/economy/rules.ts'
import { RESOURCES } from '../sim/map/types.ts'
import { ResourceIcon, Sign } from './icons.tsx'

/** Lo que cuesta algo. Lo que no llega sale en rojo. */
export function Cost({ cost, stock }: { cost: Bag; stock: readonly number[] }) {
  return (
    <span className="coste">
      {RESOURCES.map((id, k) =>
        cost[k] ? (
          <span key={id} data-falta={stock[k]! < cost[k] || undefined} title={`${cost[k]} de ${recursos.tipos[id].nombre.toLowerCase()}`}>
            <ResourceIcon id={id} />
            {cost[k]}
          </span>
        ) : null,
      )}
    </span>
  )
}

/** Lo que todavía no se puede pedir enseña con qué edad llega. */
export const NeedsAge = ({ age }: { age: number }) => (
  <span className="coste luego">
    <Sign name="edad" />
    {AGES[age]!.nombre}
  </span>
)
