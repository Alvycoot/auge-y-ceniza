interface KeyboardLock {
  lock?(codes: string[]): Promise<void>
  unlock?(): void
}

/** Teclas que el navegador se quedaría para sí: Ctrl+W, Ctrl+1… */
const GAME_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', ...Array.from({ length: 9 }, (_, i) => `Digit${i + 1}`)]

/**
 * Entra o sale de pantalla completa. En Chrome y Edge, además, Ctrl+W deja de
 * cerrar la pestaña mientras dura. Escape sigue saliendo siempre.
 */
export async function toggleFullscreen(): Promise<void> {
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard
  if (document.fullscreenElement) {
    keyboard?.unlock?.()
    await document.exitFullscreen()
    return
  }
  await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
  await keyboard?.lock?.(GAME_KEYS).catch(() => {})
}
