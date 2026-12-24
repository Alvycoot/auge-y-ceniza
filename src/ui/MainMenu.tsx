import { useEffect, useRef, useState, type ReactNode } from 'react'
import { version } from '../../package.json'
import { missionsWon, nextMission, type Progress } from '../app/campaign.ts'
import type { Engine } from '../app/engine.ts'
import { canOpen, type Card } from '../app/saves.ts'
import juego from '../data/juego.json'
import { MISSION_IDS, MISSIONS } from '../sim/missions/mission.ts'
import { FullscreenButton } from './FullscreenButton.tsx'
import { SavesPanel, useCards } from './SavesPanel.tsx'
import { SettingsPanel, type Preferences } from './SettingsPanel.tsx'
import { progressText, titleText, whenText } from './texts.ts'

/** Lo que se abre al lado del menú sin salir de él. */
type Page = 'cargar' | 'ajustes'
const TITLES: Record<Page, string> = { cargar: 'Partidas guardadas', ajustes: 'Ajustes' }

interface Props {
  engine: Engine
  preferences: Preferences
  progress: Progress
  /** Lo que haya fallado al abrir una partida guardada. */
  error: string | null
  onOpen(card: Card): void
  onQuick(): void
  onCampaign(): void
}

/** El menú principal, sobre un pueblo de cada civilización. */
export function MainMenu({ engine, preferences, progress, error, onOpen, onQuick, onCampaign }: Props) {
  const [page, setPage] = useState<Page | null>(null)
  const cards = useCards(engine.saves)
  const last = cards?.find(canOpen)
  const toggle = (next: Page) => setPage(page === next ? null : next)
  const list = useRef<HTMLElement>(null)
  // Con las flechas se sube y se baja por el menú, y con Escape se cierra lo que se haya abierto al lado.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return setPage(null)
      const step = { ArrowUp: -1, ArrowDown: 1 }[event.key]
      const focus = document.activeElement
      // En un panel, las flechas son de sus controles.
      if (!step || (focus && focus !== document.body && !list.current!.contains(focus))) return
      const all = [...list.current!.querySelectorAll<HTMLElement>('button:not(:disabled)')]
      const at = all.indexOf(focus as HTMLElement)
      all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length]?.focus()
      event.preventDefault()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  // Si no se ha podido abrir la que se pedía, se enseña la lista con el motivo.
  useEffect(() => {
    if (error) setPage('cargar')
  }, [error])
  return (
    <div className="menu">
      <div className="indice" data-panel>
        <h1>
          Auge <span>y Ceniza</span>
          <small lang="en">{juego.edicion}</small>
        </h1>
        <nav aria-label="Menú principal" ref={list}>
          {last && (
            <Entry name="Continuar" onClick={() => onOpen(last)}>
              {titleText(last)}, {progressText(last)}. {whenText(last.date)}
            </Entry>
          )}
          <Entry name="Partida rápida" onClick={onQuick}>
            {last ? null : 'Elige el mapa, tu civilización, tus colores y la dificultad'}
          </Entry>
          <Entry name="Campaña" onClick={onCampaign}>
            {campaignText(progress)}
          </Entry>
          <Entry name="Cargar partida" open={page === 'cargar'} onClick={() => toggle('cargar')} />
          <Entry name="Ajustes" open={page === 'ajustes'} onClick={() => toggle('ajustes')} />
        </nav>
        <footer>
          <span>Versión {version}</span>
          <a href={`${import.meta.env.BASE_URL}licencias.txt`} target="_blank" rel="noreferrer">
            Créditos
          </a>
          <FullscreenButton keys={preferences.keys} />
        </footer>
      </div>
      {page && (
        <section className="panel hoja" data-panel aria-label={TITLES[page]}>
          <h2>{TITLES[page]}</h2>
          {page === 'cargar' ? <SavesPanel saves={engine.saves} error={error} onOpen={onOpen} /> : <SettingsPanel {...preferences} />}
        </section>
      )}
    </div>
  )
}

/** Por dónde va la campaña. */
function campaignText(progress: Progress): string {
  const next = nextMission(progress)
  if (!next) return 'El valle es vuestro. Puedes repetir cualquier misión'
  if (missionsWon(progress) === 0) return 'Seis misiones. La primera enseña a jugar'
  return `Sigue la misión ${MISSION_IDS.indexOf(next) + 1} de ${MISSION_IDS.length}: ${MISSIONS[next].nombre}`
}

function Entry({ name, open, onClick, children }: { name: string; open?: boolean; onClick(): void; children?: ReactNode }) {
  return (
    <button type="button" aria-expanded={open} onClick={onClick}>
      {name}
      {children && <small>{children}</small>}
    </button>
  )
}
