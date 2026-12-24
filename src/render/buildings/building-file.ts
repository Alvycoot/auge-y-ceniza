/** Lo que hay en `edificios.bin`, que escribe `tools/build-buildings.ts` y lee el juego. */
export interface BuildingModel {
  position: Float32Array
  /** Color a la mitad (rgb) y si lo pone el bando (a), como en las piezas propias. */
  paint: Uint16Array
  /** Triángulos de todos los niveles de detalle, seguidos. */
  index: Uint16Array
  levels: { start: number; count: number }[]
}

export type Spot = [x: number, y: number, z: number]

export interface BuildingFile {
  models: Record<string, BuildingModel>
  /** Dónde está el eje de las aspas del molino. */
  hub: Spot
  /** Dónde arde un fuego en cada edificio. */
  fires: Record<string, Spot[]>
}
