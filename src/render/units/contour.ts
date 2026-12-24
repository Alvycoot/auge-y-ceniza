import type { Node, NodeBuilder } from 'three/webgpu'
import { cameraFar, cameraNear, Fn, float, max, perspectiveDepthToViewZ, positionView, screenSize, screenUV, smoothstep, vec2 } from 'three/tsl'
import type { Scenery } from '../tsl.ts'

/** Grosor de la línea, en puntos de una pantalla de mil líneas. */
const WIDTH = 1.8
/** Hacia dónde se mira: a los lados y arriba. Por abajo la figura toca el suelo. */
const LOOKS = [[-1, 0], [1, 0], [-0.6, -0.8], [0.6, -0.8]] as const
/** Casillas de más a las que tiene que estar lo de al lado para que haya línea, y para que sea entera. */
const [SOME, FULL] = [0.35, 0.95]

/**
 * Cuánto borde hay en cada punto, de 0 a 1: lo hay donde, justo al lado, lo que se ve queda
 * bastante más lejos. Sale una línea fina en la cabeza y los hombros que se pierde hacia los
 * pies. Solo lo hay en los pases que enseñan a los materiales la profundidad de la escena.
 */
export const contour = Fn((builder: NodeBuilder): Node<'float'> => {
  const { scenery } = builder.context as Partial<Scenery>
  if (!scenery) return float(0)
  const step = vec2(screenSize.y.mul(WIDTH / 1000)).div(screenSize)
  const behind = ([x, y]: readonly [number, number]) => positionView.z.sub(perspectiveDepthToViewZ(scenery.sample(screenUV.add(step.mul(vec2(x, y)))).r, cameraNear, cameraFar))
  return smoothstep(SOME, FULL, LOOKS.map(behind).reduce((a, b) => max(a, b)))
})
