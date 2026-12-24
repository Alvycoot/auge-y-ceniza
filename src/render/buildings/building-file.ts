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
/** Un fuego, con el tamaño de su llama. */
export type Fire = [x: number, y: number, z: number, size: number]

/** Todo va por el nombre del modelo, que lleva detrás el de su civilización: `molino_romanos`. */
export interface BuildingFile {
  models: Record<string, BuildingModel>
  /** Dónde está el eje de lo que da vueltas, en los modelos que lo tienen. Las aspas son otro modelo. */
  hubs: Record<string, Spot>
  /** Los braseros y antorchas de cada edificio. */
  fires: Record<string, Fire[]>
}
