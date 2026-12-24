import type { KeyMap } from './keys.ts'

interface KeyboardLock {
  lock?(codes: string[]): Promise<void>
  unlock?(): void
}

/** Con Control, el navegador se quedaría con estas: cerrar o cambiar de pestaña. */
const GROUP_KEYS = Array.from({ length: 9 }, (_, i) => `Digit${i + 1}`)

/**
 * Entra o sale de pantalla completa. En Chrome y Edge, además, las teclas del juego
 * llegan todas al juego: Ctrl+W no cierra la pestaña y Escape no sale con un toque,
 * sino manteniéndolo pulsado.
 */
export async function toggleFullscreen(keys: KeyMap): Promise<void> {
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard
  if (document.fullscreenElement) {
    keyboard?.unlock?.()
    await document.exitFullscreen()
    return
  }
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
  await keyboard?.lock?.([...GROUP_KEYS, 'KeyW', ...Object.values(keys).flat()]).catch(() => {})
}
