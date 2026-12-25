import type { ReactNode } from 'react'
import type { CivId } from '../sim/civs.ts'
import type { BuildingType } from '../sim/economy/rules.ts'
import type { MapType, ResourceId } from '../sim/map/types.ts'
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
  legionario: (
    <>
      <path d="M7 5c4.500-1.500 9.500-1.500 14 0v18c-4.500 1.500-9.500 1.500-14 0z" />
      <circle cx="14" cy="14" r="2.500" />
      <path d="M14 4v7.500M14 16.500V24M7 14h4.500M16.500 14H21" />
    </>
  ),
  berserker: (
    <>
      <path d="M8 25 18.500 8M20 25 9.500 8" />
      <path d="M16.500 8.500 20 3.500c3.500.5 5.500 3 5.500 6.500l-6 2zM11.500 8.500 8 3.500C4.500 4 2.500 6.500 2.500 10l6 2z" />
    </>
  ),
  carro: (
    <>
      <circle cx="9.500" cy="18.500" r="6" />
      <path d="M9.500 12.500v12M3.500 18.500h12M5.300 14.300l8.400 8.400M13.700 14.300l-8.400 8.400" />
      <path d="M3 12V5.500c3-.5 8 .5 11.500 4.500v3M15.500 16.500h10l-2-4" />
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
  catapulta: (
    <>
      <circle cx="7" cy="21.500" r="3.500" />
      <circle cx="21" cy="21.500" r="3.500" />
      <path d="M3 17.500h22M9 17.500 19.500 7M12.500 17.500l3-7 4.500 7" />
      <path d="M17.500 5.500c.5-2.500 4.500-3 5.500-.5s-1.500 4.500-3.500 3.500z" />
    </>
  ),
  carreta: (
    <>
      <circle cx="10" cy="20.500" r="4.500" />
      <path d="M10 16v9M5.500 20.500h9M2.500 16h16.500M19 16l6.500 2.500" />
      <path d="M3.500 16C2 9.500 5 5 10.500 5s8.500 4.500 7.500 11M8 5.500C6.500 8.500 6.500 12.500 7.500 16M13 5.500c1.500 3 1.500 7 .5 10.500" />
    </>
  ),
  explorador: (
    <>
      <circle cx="14" cy="14" r="11" />
      <path d="M19.500 8.500 16 16l-7.500 3.500L12 12zM12 12l4 4" />
      <path d="M14 3v2.500M14 22.500V25M3 14h2.500M22.500 14H25" />
    </>
  ),
}

const RESOURCE_DRAWINGS: Record<ResourceId, ReactNode> = {
  comida: (
    <>
      <path d="M14 9c-4.500-3-10 0-10 6 0 5.500 4 10 7 10 1.300 0 2-.7 3-.7s1.700.7 3 .7c3 0 7-4.500 7-10 0-6-5.500-9-10-6z" />
      <path d="M14 9c0-3 1.200-5 4-6" />
    </>
  ),
  madera: (
    <>
      <circle cx="8" cy="20" r="4.500" />
      <circle cx="20" cy="20" r="4.500" />
      <circle cx="14" cy="10" r="4.500" />
      <path d="M8 20h.01M20 20h.01M14 10h.01" />
    </>
  ),
  oro: (
    <>
      <path d="M3 22 7.500 9h13L25 22z" />
      <path d="M7.500 9 10 14h8l2.500-5M10 14l-1.500 8M18 14l1.500 8" />
    </>
  ),
  piedra: (
    <>
      <path d="m4 20 2.500-8L13 6l8 3 4 9-3.500 5H7z" />
      <path d="m13 6-.5 8 7.500 3 5 1M12.500 14 7 23" />
    </>
  ),
}

const BUILDING_DRAWINGS: Record<BuildingType, ReactNode> = {
  casa: <path d="M3 14.500 14 5l11 9.500M6.500 12v11.500h15V12M12 23.500V17h4v6.500" />,
  almacen: (
    <>
      <path d="M3 12 14 5l11 7M5.500 11v12.500M22.500 11v12.500" />
      <path d="M9 23.500V18h5v5.500zM14 23.500V14h5v9.500z" />
    </>
  ),
  molino: (
    <>
      <path d="m10 25 1.500-12h5L18 25z" />
      <path d="m14 11-8-7M14 11l8-7M14 11l-7 7M14 11l7 7" />
      <circle cx="14" cy="11" r="1.500" />
    </>
  ),
  cultivo: (
    <>
      <path d="M3 24h22M3 20h22" />
      <path d="M7 20V9m0 6-3-2.500M7 15l3-2.500M14 20V7m0 7-3-2.500m3 2.500 3-2.500M21 20V9m0 6-3-2.500m3 2.500 3-2.500" />
    </>
  ),
  cuartel: (
    <>
      <path d="M5 4l3.500.5L20 16l-2.500 2.500L6 7zM23 4l-3.500.5L16 8M12 12l-4 4 2.500 2.500 4-4" />
      <path d="m15.500 21 7-7M12.500 21l-7-7M20 18l4 5M8 18l-4 5" />
    </>
  ),
  torre: (
    <>
      <path d="M9.500 25 10.500 11h7l1 14z" />
      <path d="M8 11V4.500h3V7h1.500V4.500h3V7H17V4.500h3V11z" />
      <path d="M14 15v3.500M12.500 25v-3h3v3" />
    </>
  ),
  galeria: (
    <>
      <circle cx="12.500" cy="15.500" r="9" />
      <circle cx="12.500" cy="15.500" r="4.500" />
      <path d="M12.500 15.500 24 4M20 4v4h4" />
    </>
  ),
  establo: (
    <>
      <path d="M7 24.500h3.500C6.500 15 8 7.500 14 7.500s7.500 7.500 3.500 17H21C27 13 23 3.500 14 3.500S1 13 7 24.500z" />
      <path d="M6 13h.01M22 13h.01M8.500 7.500h.01M19.500 7.500h.01" />
    </>
  ),
  taller: (
    <>
      <circle cx="14" cy="14" r="7" />
      <circle cx="14" cy="14" r="2.500" />
      <path d="M14 3v4M14 21v4M3 14h4M21 14h4M6.200 6.200 9 9M19 19l2.800 2.800M21.800 6.200 19 9M9 19l-2.800 2.800" />
    </>
  ),
  centro: (
    <>
      <path d="M3 24.500V14l11-7 11 7v10.500zM11 24.500V18h6v6.500" />
      <path d="M14 7V2l5 1.700L14 5.500" />
    </>
  ),
}

/** Una corona de laurel, un barco largo y una pirámide; y un dado para dejarlo al azar. */
const CIV_DRAWINGS: Record<CivId | 'azar', ReactNode> = {
  romanos: (
    <>
      <path d="M12.500 25C7 23.500 4 19 4.500 13M15.500 25c5.500-1.500 8.500-6 8-12" />
      <path d="M4.500 13C2.500 11.500 2.500 9 4 7c2 1.500 2.300 4 .5 6zM5.500 18.500c-2.500-.3-3.800-2-4-4.500 2.500.2 4 2 4 4.500zM8.500 22.500c-2.300.7-4.300 0-5.500-2 2.300-1 4.300-.2 5.500 2zM5.500 17c-.3-2.500.8-4.300 3-5 .8 2.300-.3 4.300-3 5zM8 21.500c.3-2.300 1.800-3.600 4-3.700 0 2.300-1.500 3.700-4 3.700z" />
      <path d="M23.500 13c2-1.500 2-4 .5-6-2 1.500-2.300 4-.5 6zM22.500 18.500c2.500-.3 3.800-2 4-4.500-2.500.2-4 2-4 4.500zM19.500 22.500c2.300.7 4.300 0 5.500-2-2.300-1-4.300-.2-5.500 2zM22.500 17c.3-2.500-.8-4.300-3-5-.8 2.300.3 4.300 3 5zM20 21.500c-.3-2.300-1.800-3.600-4-3.700 0 2.300 1.500 3.700 4 3.700z" />
    </>
  ),
  vikingos: (
    <>
      <path d="M4.500 9C2 10 1.700 12.500 3 16.500 5 22 9 24 14 24s9-2 11-7.500c1.300-4 1-6.500-1.500-7.500" />
      <path d="M3 16.500c7 2.700 15 2.700 22 0M14 18.500V3" />
      <path d="M8 5.500c4 1 8 1 12 0 1.300 3 1.300 6 0 9-4 1-8 1-12 0-1.300-3-1.300-6 0-9zM11 6v9M17 6v9" />
    </>
  ),
  egipcios: (
    <>
      <path d="M2 24 13 7l11 17zM13 7l4 17M7.500 15.500h9.500" />
      <circle cx="22.500" cy="6.500" r="3" />
    </>
  ),
  azar: (
    <>
      <path d="M7.500 4.500h13a3 3 0 0 1 3 3v13a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3v-13a3 3 0 0 1 3-3z" />
      <path d="M9.500 9.500h.01M18.500 9.500h.01M14 14h.01M9.500 18.500h.01M18.500 18.500h.01" strokeWidth="3" />
    </>
  ),
}

/** Lo que no es ni tropa ni edificio. */
const SIGNS = {
  gente: <path d="M14 13a4.500 4.500 0 1 0 0-9 4.500 4.500 0 0 0 0 9zM5 24.500c0-6 4-8.500 9-8.500s9 2.500 9 8.500" />,
  edad: <path d="M14.500 3c1 5 7 7 7 13.500a7.500 7.500 0 0 1-15 0c0-3 2-4.500 2.500-7.500 2 1 3 2.500 3 4.500 1.700-2 3-6 2.500-10.500z" />,
  pausa: <path d="M10 6v16M18 6v16" />,
  completa: <path d="M5 10.500V5h5.500M23 10.500V5h-5.500M5 17.500V23h5.500M23 17.500V23h-5.500" />,
  teclas: <path d="M4 8h20v12H4zM8 12h.500M12 12h.500M16 12h.500M20 12h.500M9.500 16h9" />,
  pantalla: <path d="M4 6h20v13H4zM10 23h8M14 19v4" />,
  sonido: <path d="M4 11v6h4.500l6 5V6l-6 5zM18 10.500c1.600 1.800 1.600 5.200 0 7M21 7.500c3.400 3.600 3.400 9.400 0 13" />,
  callado: <path d="M4 11v6h4.500l6 5V6l-6 5zM18.500 11l6 6M24.500 11l-6 6" />,
  parar: <path d="M8 8h12v12H8z" />,
  hecho: <path d="M5.500 14.500 11.500 20.500 22.500 8" strokeWidth="2.600" />,
  fallado: <path d="M8 8l12 12M20 8 8 20" strokeWidth="2.600" />,
  pendiente: <circle cx="14" cy="14" r="7.500" />,
  cerrado: <path d="M7 13h14v11H7zM10 13V9a4 4 0 0 1 8 0v4" />,
  sitio: (
    <>
      <path d="M14 25c-5-6-7.500-9.500-7.500-13a7.500 7.500 0 0 1 15 0c0 3.500-2.500 7-7.500 13z" />
      <circle cx="14" cy="12" r="2.500" />
    </>
  ),
  charla: <path d="M4.500 6h19v12.500H13L8 23v-4.500H4.500zM9 10.500h10M9 14h6" />,
  plegar: <path d="m7 11 7 7 7-7" />,
  ataque: <path d="M24 4l-1 5.500L13.500 19 9 14.500 18.500 5zM6.500 13l8.500 8.500M10.500 17.500 5 23M3.500 21.500l3 3" />,
  disparo: <path d="M4.500 16.500 16 5M10 5h6v6M12 23.500 23.500 12M17.500 12h6v6" />,
  cadencia: <path d="M14 23.500a9.500 9.500 0 1 0 0-19 9.500 9.500 0 0 0 0 19zM14 8.500V14l4 2.500" />,
  alcance: <path d="M3 14h3.500M10 14h3.500M17 14h7.500M20 9.500l4.500 4.500-4.500 4.500" />,
  armadura: <path d="M14 3.500 23 6.500v7c0 5.500-3.500 9-9 11.500-5.500-2.500-9-6-9-11.500v-7z" />,
  flechas: <path d="M14 3.500 23 6.500v7c0 5.500-3.500 9-9 11.500-5.500-2.500-9-6-9-11.500v-7zM10 17.500 17.500 10M13 9.500h5v5" />,
  piedras: (
    <>
      <path d="M14 3.500 23 6.500v7c0 5.500-3.500 9-9 11.500-5.500-2.500-9-6-9-11.500v-7z" />
      <circle cx="14" cy="13.500" r="3.500" />
    </>
  ),
  velocidad: <path d="m6 6.500 7.500 7.500L6 21.500M14.500 6.500 22 14l-7.500 7.500" />,
  vision: (
    <>
      <path d="M2.500 14C5.500 8.500 9.500 6 14 6s8.500 2.500 11.500 8c-3 5.500-7 8-11.500 8S5.500 19.500 2.500 14z" />
      <circle cx="14" cy="14" r="3" />
    </>
  ),
  carga: <path d="M10 4.500h8l-2 4.500c5 3 7.500 6.500 7.500 10 0 3.500-3 5-9.500 5s-9.500-1.500-9.500-5c0-3.500 2.500-7 7.500-10zM11.500 9h5" />,
  volver: <path d="M17.5 5.500 9 14l8.500 8.500" />,
  borrar: <path d="M5 8h18M11 8V4.500h6V8M7.500 8l1 15.500h11l1-15.500M12 12v7.500M16 12v7.500" />,
  ajustes: (
    <>
      <path d="M4 8.500h9M19 8.500h5M4 19.500h5M15 19.500h9" />
      <circle cx="16" cy="8.500" r="3" />
      <circle cx="12" cy="19.500" r="3" />
    </>
  ),
}

function Drawing({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.700" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

export const UnitIcon = ({ type }: { type: UnitType }) => <Drawing>{UNITS[type]}</Drawing>
export const BuildingIcon = ({ type }: { type: BuildingType }) => <Drawing>{BUILDING_DRAWINGS[type]}</Drawing>
export const CivIcon = ({ civ }: { civ: CivId | 'azar' }) => <Drawing>{CIV_DRAWINGS[civ]}</Drawing>
/** Cada recurso lleva su color, para encontrarlo sin leer. */
export const ResourceIcon = ({ id }: { id: ResourceId }) => <Drawing className={`recurso ${id}`}>{RESOURCE_DRAWINGS[id]}</Drawing>
export const Sign = ({ name }: { name: keyof typeof SIGNS }) => <Drawing>{SIGNS[name]}</Drawing>
