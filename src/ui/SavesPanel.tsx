import { useEffect, useState, useSyncExternalStore } from 'react'
import { canOpen, type Card, type Saves } from '../app/saves.ts'
import { Sign } from './icons.tsx'
import { mapText, progressText, sidesText, whenText } from './texts.ts'
import { useSure } from './use-sure.ts'

/** Las partidas guardadas, o `null` mientras se leen. */
export const useCards = (saves: Saves): readonly Card[] | null => useSyncExternalStore(saves.subscribe, () => saves.cards)
/** Por qué no se puede guardar ni leer, si es que no se puede. */
export const useTrouble = (saves: Saves): string | null => useSyncExternalStore(saves.subscribe, () => saves.trouble)

interface Props {
  saves: Saves
  /** Lo que haya fallado al abrir una. */
  error: string | null
  onOpen(card: Card): void
}

/** La lista de partidas guardadas, para abrirlas o borrarlas. */
export function SavesPanel({ saves, error, onOpen }: Props) {
  const cards = useCards(saves)
  const trouble = useTrouble(saves) ?? error
  // Puede haber cambiado en otra pestaña.
  useEffect(() => void saves.refresh(), [saves])
  return (
    <div className="guardadas">
      {trouble && (
        <p className="aviso" role="alert">
          {trouble}
        </p>
      )}
      {cards?.length === 0 && !trouble && <p className="nota">Todavía no hay ninguna. Las partidas se guardan solas cada minuto y al salir, y también puedes guardarlas desde el menú de pausa.</p>}
      <ul>
        {cards?.map((card) => (
          <SavedMatch key={card.id} card={card} onOpen={() => onOpen(card)} onRemove={() => void saves.remove(card.id).catch(() => {})} />
        ))}
      </ul>
    </div>
  )
}

function SavedMatch({ card, onOpen, onRemove }: { card: Card; onOpen(): void; onRemove(): void }) {
  const [asking, ask] = useSure()
  const open = canOpen(card)
  const name = `${mapText(card.settings)}, ${progressText(card)}`
  return (
    <li>
      <button type="button" className="abrir" disabled={!open} aria-label={`Abrir ${name}`} onClick={onOpen}>
        <Photo blob={card.photo} />
        <span>
          <strong>{mapText(card.settings)}</strong>
          <span>{progressText(card)}</span>
          <small>{open ? sidesText(card) : `Se guardó con la versión ${card.version} del juego y ya no se puede abrir`}</small>
          <small>
            {whenText(card.date)}
            {card.auto && <em>Guardado automático</em>}
          </small>
        </span>
      </button>
      <button type="button" className={asking ? 'principal' : 'icono'} title="Borrar" aria-label={asking ? `Sí, borrar ${name}` : `Borrar ${name}`} onClick={asking ? onRemove : ask}>
        {asking ? '¿Borrar?' : <Sign name="borrar" />}
      </button>
    </li>
  )
}

/** Cómo se veía la partida al guardarla. */
export function Photo({ blob }: { blob: Blob | null }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!blob) return
    const made = URL.createObjectURL(blob)
    setUrl(made)
    return () => URL.revokeObjectURL(made)
  }, [blob])
  return <span className="foto">{url && <img src={url} alt="" />}</span>
}
