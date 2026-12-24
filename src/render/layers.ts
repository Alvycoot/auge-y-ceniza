import { Layers } from 'three/webgpu'

/** Capas de la escena: deciden qué cámaras ven cada cosa. La 0 es la de siempre. */

/** Solo da sombra: no lo ve la cámara del juego. */
export const SHADOW_LAYER = 1
/** Se ve y da sombra, pero no entra en el cálculo de los rincones, que no sabe de recortes. */
export const CUT_LAYER = 2

/** Lo que sí entra en el cálculo de los rincones. */
export const WHOLE = new Layers()
