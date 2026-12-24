import type { Engine } from '../app/engine.ts'
import { keyLabel, type KeyMap } from '../app/keys.ts'
import type { Match } from '../app/match.ts'
import recursos from '../data/recursos.json'
import { AGES } from '../sim/economy/rules.ts'
import { RESOURCES } from '../sim/map/types.ts'
import { ResourceIcon, Sign, UnitIcon } from './icons.tsx'
import { Key, useLayoutMap } from './Key.tsx'
import { usePulse } from './use-match.ts'

const people = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Reservas, habitantes, edad y aldeanos parados: lo que hay que mirar todo el rato. */
export function ResourceBar({ engine, match, keys }: { engine: Engine; match: Match; keys: KeyMap }) {
  const { me } = match
  const letters = useLayoutMap()
  const progress = () => Math.floor((match.ageProgress ?? 0) * 100)
  usePulse(engine, () => {
    const { stock, population, room, age, advancing } = match.me
    return [...stock, population, room, age, advancing, progress(), match.idle.length, ...match.workers].join()
  })
  const { workers } = match
  const idle = match.idle.length
  const full = me.population >= me.room
  const age = AGES[me.age]!
  const [idleKey] = keys.ocioso
  return (
    <div className="barra reservas" data-panel>
      <ul aria-label="Reservas">
        {RESOURCES.map((id, k) => (
          <li key={id} title={`${recursos.tipos[id].nombre}: ${people(workers[k]!, 'aldeano la recoge', 'aldeanos la recogen')}`}>
            <ResourceIcon id={id} />
            <strong>{me.stock[k]}</strong>
            <span aria-label="aldeanos">{workers[k] ? workers[k] : '–'}</span>
          </li>
        ))}
      </ul>
      <p className="gente" data-lleno={full || undefined} title={full ? 'No cabe nadie más: construye casas' : 'Habitantes y sitio que hay para ellos'}>
        <Sign name="gente" />
        <strong>
          {me.population}/{me.room}
        </strong>
      </p>
      <p className="edad" title={age.nombre} data-pasando={me.advancing || undefined}>
        <Sign name="edad" />
        <strong>{age.corto}</strong>
        {me.advancing && (
          <>
            {' '}
            {AGES[me.age + 1]!.corto}, {progress()} %
          </>
        )}
      </p>
      <button
        type="button"
        className="parados"
        data-hay={idle > 0 || undefined}
        title={idle > 0 ? `Ir al siguiente aldeano parado${idleKey ? ` (${keyLabel(idleKey, letters)})` : ''}` : 'Todos los aldeanos están trabajando'}
        onClick={() => engine.commander.pickIdle()}
      >
        <UnitIcon type="aldeano" />
        <strong>{idle}</strong> <span className="largo">{idle === 1 ? 'parado' : 'parados'}</span>
        <Key code={idleKey} />
      </button>
    </div>
  )
}
