/**
 * Lo que hay en `unidades.bin`, que escribe `tools/build-units.ts` y lee el juego.
 *
 * Cada animación se guarda como posturas del esqueleto; los movimientos de cada vértice se
 * calculan al cargar y así el archivo ocupa muy poco.
 */
export interface Clip {
  /** Primera postura y cuántas tiene. */
  from: number
  frames: number
  seconds: number
  /** Casillas que se avanzan en un ciclo; 0 si no se mueve del sitio. */
  stride: number
  /** Se hace una vez y se queda en la última postura. */
  once?: boolean
  /** En los golpes: a qué parte de la animación caen, de 0 a 1, y segundos que dura lo que queda después. */
  hit?: number
  after?: number
  /** Entre qué momentos no lleva encima lo que lanza: ya ha salido y aún no ha cogido otro. */
  bare?: [from: number, to: number]
}

export interface Rig {
  bones: number
  clips: Record<string, Clip>
  /** Postura × hueso × 12: las tres primeras filas de cada matriz. */
  poses: Float32Array
}

export interface UnitModel {
  rig: string
  /** Animaciones del esqueleto que usa este modelo. */
  clips: string[]
  /** Vértices en la postura de reposo. */
  position: Float32Array
  /** Color a la mitad (rgb) y quién lo pone (a, dividido entre 8). */
  paint: Uint16Array
  /** Cuatro huesos por vértice y lo que pesa cada uno. */
  bones: Uint8Array
  weights: Uint8Array
  /** Pieza de quita y pon a la que pertenece cada vértice, según `PARTS`; 0 si se ve siempre. */
  part: Uint8Array
  /** Triángulos de todos los niveles de detalle, seguidos. */
  index: Uint16Array
  levels: { start: number; count: number }[]
}

/**
 * Lo que se pone y se quita: las herramientas del aldeano, su carga en el orden de los
 * recursos, la flecha que tiene en la mano el arquero y la bala de la catapulta.
 */
export const PARTS = ['', 'hacha', 'pico', 'martillo', 'azada', 'comida', 'madera', 'oro', 'piedra', 'flecha', 'bala']
/** Número de la primera carga. */
export const FIRST_LOAD = PARTS.indexOf('comida')

export interface UnitFile {
  rigs: Record<string, Rig>
  models: Record<string, UnitModel>
}
