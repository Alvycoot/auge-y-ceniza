import type { MeshSSSNodeMaterial, Node } from 'three/webgpu'
import { cameraPosition, exp, float, mix, normalWorldGeometry, positionWorld, smoothstep, uniform, vec3 } from 'three/tsl'
import { TO_SUN } from './daylight.ts'

/** Lo que deja pasar una planta. */
export interface Leaves {
  /** Casillas de hojas que hay de un lado a otro. */
  deep: number
  /** Luz que sale por el otro lado, comparada con la que da el sol de frente. */
  strength: Node<'float'>
}

/** Lo que se pierde de luz por cada casilla de hojas. */
const LOSS = 0.9
/** Al atravesar una hoja, la luz sale más amarilla y casi sin azul. */
const TONE = vec3(1.3, 1.2, 0.3)
/** De cerca se nota entero. De lejos, menos: si no, las copas se ven planas. */
const NEAR = { amount: 1, tiles: 14 }
const FAR = { amount: 0.55, tiles: 55 }

/**
 * Deja que el sol atraviese las hojas y tiña su lado en sombra. El material oficial supone que
 * se mira hacia la luz, y aquí el sol siempre queda detrás de la cámara. Por eso se calcula
 * cuántas hojas ha cruzado la luz que sale por cada cara: ninguna donde empieza la sombra, y
 * la copa entera por el lado contrario al sol.
 *
 * `amount` es 1 en lo que son hojas y 0 en lo demás, como los troncos.
 */
export function letSunThrough(material: MeshSSSNodeMaterial, color: Node<'vec3'>, amount: Node<'float'>, { deep, strength }: Leaves): void {
  const sun = uniform(TO_SUN)
  const away = normalWorldGeometry.dot(sun).negate()
  const crossed = away.saturate().mul(deep).mul(amount)
  const close = smoothstep(FAR.tiles, NEAR.tiles, positionWorld.distance(cameraPosition))
  // La sombra se mira donde la luz entra en la copa. En la cara, la taparía la propia copa.
  material.receivedShadowPositionNode = positionWorld.add(sun.mul(crossed))
  material.thicknessColorNode = color.mul(TONE).mul(amount)
  material.thicknessAmbientNode = exp(crossed.mul(-LOSS)).mul(smoothstep(-0.15, 0.4, away))
  material.thicknessAttenuationNode = strength.mul(mix(FAR.amount, NEAR.amount, close)).mul(1 / Math.PI)
  // Lo que añade el material oficial al mirar hacia el sol, que aquí no pasa nunca.
  material.thicknessScaleNode = float(0)
}
