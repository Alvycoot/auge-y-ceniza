import { Layers } from 'three/webgpu'

/** Capas de la escena: deciden qué cámaras ven cada cosa. La 0 es la de siempre. */

/** Solo da sombra: no lo ve la cámara del juego. */
export const SHADOW_LAYER = 1
/** Se ve y da sombra, pero no entra en el cálculo de los rincones, que no sabe de recortes. */
export const CUT_LAYER = 2

/** Da luz: además de verse, se dibuja aparte para hacer su resplandor. */
export const GLOW_LAYER = 3

/** Señales para quien juega, como los aros y las barras de vida: no se reflejan en el agua. */
export const SIGN_LAYER = 4

/** Lo que sí entra en el cálculo de los rincones. */
export const WHOLE = new Layers()
/** Solo lo que da luz. */
export const GLOWING = new Layers()
GLOWING.set(GLOW_LAYER)
