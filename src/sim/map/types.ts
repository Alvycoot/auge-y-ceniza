import mapas from '../../data/mapas.json' with { type: 'json' }

export type MapType = keyof typeof mapas.tipos
export type MapSizeId = keyof typeof mapas.tamanos
export type ResourceId = 'comida' | 'madera' | 'oro' | 'piedra'

export const MAP_TYPES = Object.keys(mapas.tipos) as MapType[]
export const MAP_SIZES = Object.keys(mapas.tamanos) as MapSizeId[]
export const RESOURCES: readonly ResourceId[] = ['comida', 'madera', 'oro', 'piedra']

/** Todo lo que define un mapa. Mismos ajustes = mismo mapa. */
export interface MapSettings {
  semilla: string
  tipo: MapType
  tamano: MapSizeId
  /** De 2 a 4. */
  jugadores: number
  /** De 0 a 100. */
  agua: number
  /** De 0 a 100. */
  bosques: number
  /** De 0 a 100; 50 es la cantidad normal. */
  riqueza: number
}

/** Tipo de suelo de cada casilla. */
export const Suelo = {
  Hierba: 0,
  HierbaSeca: 1,
  Tierra: 2,
  Arena: 3,
  Roca: 4,
  Nieve: 5,
  /** Agua poco profunda: se puede cruzar andando. */
  Vado: 6,
  Agua: 7,
} as const

/** Motivos por los que no se puede pisar una casilla. Se pueden sumar. */
export const Bloqueo = {
  Agua: 1,
  Pendiente: 2,
  Arbol: 4,
  Recurso: 8,
  Ruina: 16,
  /** Terreno al que nadie puede llegar: islotes y cimas de mesetas. */
  Aislada: 32,
} as const

/** Los motivos que dependen del terreno y no cambian durante la partida. */
export const BLOQUEO_TERRENO = Bloqueo.Agua | Bloqueo.Pendiente | Bloqueo.Aislada

export interface Base {
  jugador: number
  x: number
  y: number
}

/** Recursos del mapa, uno por casilla. `kind` es el índice en RESOURCES. */
export interface MapNodes {
  count: number
  x: Uint16Array
  y: Uint16Array
  kind: Uint8Array
  amount: Uint16Array
  /** Valor al azar (0-255) para variar el aspecto. */
  variant: Uint8Array
}

/** Piezas de las ruinas: muros y columnas que ocupan una casilla. */
export interface MapRuins {
  count: number
  x: Uint16Array
  y: Uint16Array
  /** 0 = muro, 1 = columna. */
  kind: Uint8Array
  /** Altura que conserva, de 1 (casi derruida) a 4 (entera). */
  height: Uint8Array
}

export interface BaseReport {
  jugador: number
  /** Cantidad de cada recurso cerca de la base. */
  cantidad: Record<ResourceId, number>
  /** Casillas andando hasta el más cercano de cada recurso. */
  distancia: Record<ResourceId, number>
}

/**
 * Por qué se descarta un mapa: bases incomunicadas por el terreno o por el
 * bosque, falta de sitio para los recursos, o recursos mal repartidos.
 */
export type Discard = 'terreno' | 'bosque' | 'sitio' | 'reparto'

export interface MapReport {
  /** Cuántos mapas hubo que generar hasta dar con uno válido. */
  attempts: number
  discarded: Discard[]
  /** Código corto que resume el mapa entero: si coincide, el mapa es idéntico. */
  fingerprint: string
  waterPercent: number
  forestPercent: number
  /** Casillas andando entre bases vecinas. */
  baseDistance: { min: number; max: number }
  bases: BaseReport[]
  /** Base con menos entre base con más, por recurso (1 = reparto perfecto). */
  balance: Record<ResourceId, number>
}

export interface GameMap {
  settings: MapSettings
  /** Casillas por lado. */
  size: number
  /** Alturas en las esquinas de las casillas: (size + 1)². El agua está en la cota 0. */
  heights: Float32Array
  ground: Uint8Array
  /** De 0 (seco) a 255 (húmedo). */
  moisture: Uint8Array
  blocked: Uint8Array
  hasWater: boolean
  bases: Base[]
  nodes: MapNodes
  ruins: MapRuins
  report: MapReport
}
