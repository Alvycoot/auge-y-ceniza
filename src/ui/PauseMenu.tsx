import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { askToKeep } from '../app/disk.ts'
import type { Engine } from '../app/engine.ts'
import type { Match } from '../app/match.ts'
import type { Card } from '../app/saves.ts'
import { MISSIONS, type MissionId } from '../sim/missions/mission.ts'
import { Sign } from './icons.tsx'
import { SavesPanel, useTrouble } from './SavesPanel.tsx'
import { SettingsPanel, type Preferences } from './SettingsPanel.tsx'
import { clockText, mapText } from './texts.ts'

type Page = 'pausa' | 'cargar' | 'ajustes'
const TITLES: Record<Page, string> = { pausa: 'Pausa', cargar: 'Partidas guardadas', ajustes: 'Ajustes' }

interface Props {
  engine: Engine
  match: Match
  preferences: Preferences
  error: string | null
  onClose(): void
  /** Volver a ver cómo acabó la partida. */
  onResult(): void
  onOpen(card: Card): void
  onRestart(): void
  onLeave(): void
  onCampaign(id: MissionId): void
}

/** El menú de pausa. Mientras está abierto no pasa el tiempo, ni el teclado llega al juego. */
export function PauseMenu({ engine, match, preferences, error, onClose, onResult, onOpen, onRestart, onLeave, onCampaign }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [page, setPage] = useState<Page>('pausa')
  const [saving, setSaving] = useState<'no' | 'guardando' | 'guardada'>('no')
  /** Lo que se iba a hacer al salir, si no se ha podido guardar antes. */
  const [doubt, setDoubt] = useState<(() => void) | null>(null)
  const trouble = useTrouble(engine.saves)
  const over = match.outcome !== null
  const { mission } = match

  useLayoutEffect(() => {
    engine.setHeld(true)
    dialog.current!.showModal()
    return () => engine.setHeld(false)
  }, [engine])

  const back = () => {
    if (doubt) setDoubt(null)
    else if (page !== 'pausa') setPage('pausa')
    else onClose()
  }
  const goBack = useRef(back)
  goBack.current = back
  useEffect(() => {
    // Escape vuelve atrás paso a paso, en vez de cerrarlo todo.
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.code !== 'Escape') return
      event.preventDefault()
      if (!event.repeat) goBack.current()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const save = () => {
    setSaving('guardando')
    engine.keeper.save(false).then(
      () => {
        setSaving('guardada')
        askToKeep()
      },
      () => setSaving('no'),
    )
  }
  /** Antes de dejar la partida se guarda sola. Si no se puede, se pregunta. */
  const leave = (then: () => void) => {
    if (!match.atStake) return then()
    engine.keeper.save(true).then(then, () => setDoubt(() => then))
  }

  return (
    <dialog
      ref={dialog}
      className="panel pausa"
      data-panel
      data-hoja={doubt ? 'pausa' : page}
      aria-labelledby="titulo-pausa"
      onCancel={(event) => {
        event.preventDefault()
        back()
      }}
    >
      <header>
        {page !== 'pausa' && (
          <button type="button" className="icono" title="Volver" aria-label="Volver" onClick={back}>
            <Sign name="volver" />
          </button>
        )}
        <h2 id="titulo-pausa">{TITLES[page]}</h2>
        {page === 'pausa' && (
          <p className="nota">
            {mission ? MISSIONS[mission.id].nombre : mapText(match.simulation.map.settings)}, {clockText(match.seconds)}
          </p>
        )}
      </header>
      {doubt ? (
        <div className="entradas" role="alert">
          <p>{trouble}. Si dejas esta partida ahora, se pierde.</p>
          <button type="button" className="principal" onClick={() => setDoubt(null)}>
            Quedarme
          </button>
          <button type="button" onClick={doubt}>
            Dejarla de todas formas
          </button>
        </div>
      ) : page === 'cargar' ? (
        <SavesPanel saves={engine.saves} error={error} onOpen={(card) => leave(() => onOpen(card))} />
      ) : page === 'ajustes' ? (
        <SettingsPanel {...preferences} />
      ) : (
        <div className="entradas">
          <button type="button" className="principal" onClick={onClose}>
            {over ? 'Seguir mirando' : 'Seguir jugando'}
          </button>
          {over && (
            <button type="button" onClick={onResult}>
              Ver las cuentas
            </button>
          )}
          {!over && (
            <button type="button" disabled={saving === 'guardando'} onClick={save} aria-live="polite">
              {saving === 'guardada' ? 'Partida guardada' : 'Guardar partida'}
            </button>
          )}
          {trouble && saving === 'no' && (
            <p className="nota" role="alert">
              {trouble}.
            </p>
          )}
          <button type="button" onClick={() => setPage('cargar')}>
            Cargar partida
          </button>
          <button type="button" onClick={() => setPage('ajustes')}>
            Ajustes
          </button>
          <button type="button" onClick={() => leave(onRestart)}>
            Volver a empezar
          </button>
          {mission && (
            <button type="button" onClick={() => leave(() => onCampaign(mission.id))}>
              Volver a la campaña
            </button>
          )}
          <button type="button" onClick={() => leave(onLeave)}>
            Salir al menú principal
          </button>
          {match.atStake && <p className="nota">Al salir, la partida se guarda sola.</p>}
        </div>
      )}
    </dialog>
  )
}
