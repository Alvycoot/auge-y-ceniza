import { useEffect, useState } from 'react'
import { toggleFullscreen } from '../app/fullscreen.ts'
import type { KeyMap } from '../app/keys.ts'
import { Sign } from './icons.tsx'

export function FullscreenButton({ keys }: { keys: KeyMap }) {
  const [on, setOn] = useState(document.fullscreenElement !== null)
  useEffect(() => {
    const sync = () => setOn(document.fullscreenElement !== null)
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  return (
    <button type="button" className="icono" aria-pressed={on} title={on ? 'Salir de pantalla completa' : 'Pantalla completa'} aria-label="Pantalla completa" onClick={() => void toggleFullscreen(keys)}>
      <Sign name="completa" />
    </button>
  )
}
