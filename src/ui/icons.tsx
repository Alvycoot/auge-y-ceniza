import type { ReactNode } from 'react'
import type { MapType } from '../sim/map/types.ts'
import type { UnitType } from '../sim/units.ts'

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

const UNITS: Record<UnitType, ReactNode> = {
  aldeano: (
    <>
      <path d="M3 12.500c0-2 4-3.500 11-3.500s11 1.500 11 3.500-4 3-11 3-11-1-11-3z" />
      <path d="M8.500 9.300C8.500 5 10.500 3 14 3s5.500 2 5.500 6.300M8.800 15.400c.3 4.300 2 7.100 5.200 7.100s4.900-2.800 5.200-7.100" />
      <path d="M8 21.500l6 4.500 6-4.500" />
    </>
  ),
  soldado: (
    <>
      <path d="M6 17c0-6.500 3-10 8-10s8 3.500 8 10v4c0 2.500-1.500 4-4 5h-8c-2.500-1-4-2.500-4-5z" />
      <path d="M9 16h10M14 16v7" />
      <path d="M8 5.500C10 3 12 2 14 2s4 1 6 3.500" />
    </>
  ),
  jinete: (
    <>
      <path d="M9 26c-.5-5 1-7.500 3.500-10.500-2 .2-3.800 1.200-5.300 3L4 16c.8-4.500 3.500-8.200 8-9.500L13 3l2.700 3c5 1.200 8.300 7 7.800 20z" />
      <path d="M12.500 10.500h.01M18 9.500c1.800 2.500 2.600 5.500 2.700 9" />
    </>
  ),
  arquero: (
    <>
      <path d="M10 3c10.500 3 10.500 19 0 22" />
      <path d="M10 3 7.500 14 10 25" />
      <path d="M4 14h20M20.500 10.500 24 14l-3.500 3.500M3.500 11.500 6 14l-2.500 2.500" />
    </>
  ),
}

export function UnitIcon({ type }: { type: UnitType }) {
  return (
    <svg viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {UNITS[type]}
    </svg>
  )
}
