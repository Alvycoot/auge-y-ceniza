import type { ReactNode } from 'react'
import type { MapType } from '../sim/map/types.ts'

/** Símbolos de mapa antiguo para cada tipo de terreno, dibujados a línea. */
const DRAWINGS: Record<MapType, ReactNode> = {
  llanura: (
    <>
      <path d="M2 25c8-7 15-7 22-3s14 3 22-3" />
      <path d="M8 16v-5m-3 5-1.5-4M11 16l1.5-4M29 13V8m-3 5-1.5-4M32 13l1.5-4M39 17v-4m-2.5 4-1-3m6 3 1-3" />
    </>
  ),
  bosque: (
    <>
      <path d="M10 26v-5M24 24v-6M38 26v-5" />
      <path d="M10 6 4 14h3l-4 7h14l-4-7h3zM24 2l-7 9h3l-5 7h18l-5-7h3zM38 6l-6 8h3l-4 7h14l-4-7h3z" />
    </>
  ),
  desierto: (
    <>
      <path d="M2 24c7-9 14-11 22-4 7-6 14-6 22 4" />
      <path d="M8 21c4-1 7-3 9-6M31 19c4 0 7 2 9 4" />
      <circle cx="36" cy="8" r="4" />
      <path d="M36 1v-1M43 8h2M41 3l1.400-1.400M31 3l-1.400-1.400M29 8h-2" />
    </>
  ),
  paso: (
    <>
      <path d="M2 26 14 5l7 12M46 26 33 3 21 24" />
      <path d="m10 12 4 3 3-4M28.500 11l4 4 5-4" />
      <path d="M17 26c2-3 4-3 5-6" strokeDasharray="2 2.200" />
    </>
  ),
}

export function TerrainIcon({ type }: { type: MapType }) {
  return (
    <svg viewBox="0 0 48 28" width="48" height="28" fill="none" stroke="currentColor" strokeWidth="1.500" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {DRAWINGS[type]}
    </svg>
  )
}
