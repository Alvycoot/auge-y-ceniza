import { useEffect, useState } from 'react'
import { ACTION_NAMES, assignKey, canAssign, clash, defaultKeys, keyLabel, SECTIONS, SLOTS, type Action, type KeyMap } from '../app/keys.ts'
import { useLayoutMap } from './Key.tsx'

const SECTION_NAMES: Record<(typeof SECTIONS)[number]['id'], string> = {
  camara: 'Cámara',
  elegir: 'Aldeanos y tropas',
  partida: 'Partida',
  tropas: 'Con tropas elegidas',
  construir: 'Con aldeanos elegidos: construir',
  edificios: 'En el edificio elegido',
}
const MOUSE: [how: string, what: string][] = [
  ['Clic o recuadro', 'Elegir unidades; un clic, también un edificio'],
  ['Doble clic', 'Elegir todas las unidades o los edificios de ese tipo que se vean. También con Ctrl + clic'],
  ['Mayús + clic', 'Añadir o quitar; al construir, poner varios; al entrenar, cinco de una vez'],
  ['Clic derecho', 'Mandar a ese punto, recoger, construir, reparar o atacar. También en el minimapa'],
  ['Mayús + clic derecho', 'Sumar esa orden a las que ya tienen: las cumplen una detrás de otra'],
  ['Rueda', 'Acercar y alejar'],
  ['Ctrl + 1 a 9', 'Guardar lo elegido como grupo'],
  ['1 a 9', 'Elegir ese grupo; dos veces, además, ir a él'],
]

interface Slot {
  action: Action
  slot: number
}

/** Todos los controles. Las teclas se cambian pulsando sobre ellas. */
export function KeysSettings({ keys, onChange }: { keys: KeyMap; onChange(keys: KeyMap): void }) {
  const letters = useLayoutMap()
  const [waiting, setWaiting] = useState<Slot | null>(null)
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!waiting) return
    const listen = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      const { action, slot } = waiting
      const { code } = event
      const label = keyLabel(code, letters)
      // Escape sirve para arrepentirse, salvo en la acción que lo trae de fábrica.
      if (code === 'Escape' && !defaultKeys()[action].includes(code)) return setWaiting(null)
      if (!canAssign(code)) return setNote(`${label} no se puede usar: elige otra.`)
      const owner = (Object.keys(keys) as Action[]).find((id) => id !== action && keys[id].includes(code) && clash(id, action))
      setNote(owner ? `${label} era de «${ACTION_NAMES[owner]}». Ahora es de «${ACTION_NAMES[action]}».` : '')
      setWaiting(null)
      onChange(assignKey(keys, action, slot, code))
    }
    const giveUp = () => setWaiting(null)
    const onPointer = ({ target }: PointerEvent) => {
      if (!(target instanceof Element) || !target.closest('[data-espera]')) giveUp()
    }
    // En la fase de captura, para que el juego no reciba también la tecla.
    window.addEventListener('keydown', listen, { capture: true })
    window.addEventListener('pointerdown', onPointer, { capture: true })
    window.addEventListener('blur', giveUp)
    return () => {
      window.removeEventListener('keydown', listen, { capture: true })
      window.removeEventListener('pointerdown', onPointer, { capture: true })
      window.removeEventListener('blur', giveUp)
    }
  }, [waiting, keys, letters, onChange])

  return (
    <>
      <dl>
        {MOUSE.map(([how, what]) => (
          <div key={how}>
            <dt>{how}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      {SECTIONS.map(({ id, actions }) => (
        <fieldset key={id}>
          <legend>{SECTION_NAMES[id]}</legend>
          {actions.map((action) => (
            <div key={action} className="accion">
              <span>{ACTION_NAMES[action]}</span>
              {Array.from({ length: SLOTS }, (_, slot) => {
                const code = keys[action][slot]
                const active = waiting?.action === action && waiting.slot === slot
                return (
                  <button
                    key={slot}
                    type="button"
                    className="tecla"
                    aria-label={`${ACTION_NAMES[action]}: ${code ? keyLabel(code, letters) : 'sin tecla'}. Cambiar`}
                    data-espera={active || undefined}
                    onClick={() => {
                      setNote('')
                      setWaiting(active ? null : { action, slot })
                    }}
                  >
                    {active ? 'Pulsa…' : code ? keyLabel(code, letters) : '+'}
                  </button>
                )
              })}
            </div>
          ))}
        </fieldset>
      ))}
      <div className="pie">
        <p className="nota" role="status">
          {note || 'Pulsa sobre una tecla para cambiarla.'}
        </p>
        <button
          type="button"
          onClick={() => {
            setWaiting(null)
            setNote('')
            onChange(defaultKeys())
          }}
        >
          Volver a las de fábrica
        </button>
      </div>
    </>
  )
}
