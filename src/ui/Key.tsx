import { useSyncExternalStore } from 'react'
import { keyLabel, readLayout } from '../app/keys.ts'

let layout: ReadonlyMap<string, string> = new Map()
let asked = false
const listeners = new Set<() => void>()

/** Las letras del teclado de quien juega; se preguntan una sola vez. */
export function useLayoutMap(): ReadonlyMap<string, string> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      if (!asked) {
        asked = true
        void readLayout().then((found) => {
          layout = found
          for (const notify of listeners) notify()
        })
      }
      return () => listeners.delete(listener)
    },
    () => layout,
  )
}

/** Una tecla dibujada. Si la acción se ha quedado sin ninguna, no pinta nada. */
export function Key({ code }: { code: string | undefined }) {
  const letters = useLayoutMap()
  return code ? <kbd>{keyLabel(code, letters)}</kbd> : null
}
