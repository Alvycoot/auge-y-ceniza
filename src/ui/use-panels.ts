import { useLayoutEffect, type RefObject } from 'react'
import type { Engine } from '../app/engine.ts'

/** Centra la vista 3D en el hueco que dejan los dos paneles. En una ventana estrecha, el de la derecha va abajo y no cuenta. */
export function usePanels(engine: Engine, left: RefObject<HTMLElement | null>, right: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const measure = () => {
      const share = (el: HTMLElement) => {
        const { top, width } = el.getBoundingClientRect()
        return top > 0 ? 0 : width / window.innerWidth
      }
      engine.setPanels(share(left.current!), share(right.current!))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [engine, left, right])
}
