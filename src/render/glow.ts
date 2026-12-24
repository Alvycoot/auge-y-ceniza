import { Color, HalfFloatType, NodeUpdateType, RGFormat, type Node, type PerspectiveCamera, type Scene } from 'three/webgpu'
import { cameraFar, cameraNear, context, Fn, pass, perspectiveDepthToViewZ, positionView, rtt, screenUV, uniform, uv, vec2, vec3, vec4 } from 'three/tsl'
import { GLOWING } from './layers.ts'

/** Parte de la resolución a la que se calcula: como es borroso, no hace falta más. */
const SCALE = 0.25
/** Hasta dónde llega cada halo, en puntos de ese tamaño: el que rodea la llama y el que se extiende. */
const REACH = { near: 2.6, wide: 9 }
/** Puntos que se miran a cada lado. */
const TAPS = 11
/** Color y fuerza de cada halo. */
const NEAR = vec3(1, 0.45, 0.1).mul(0.5)
const WIDE = vec3(1, 0.36, 0.07).mul(1.9)
/** Casillas que puede quedar una llama detrás de algo sin que cuente como tapada. */
const SLACK = 0.15

const BLACK = new Color(0, 0, 0)

type Texture = { sample(at: Node<'vec2'>): Node<'vec4'> }

/** Peso de cada punto en una campana de Gauss. Se miran de dos en dos, justo en medio. */
function bell(reach: number): number[] {
  const weights = Array.from({ length: TAPS }, (_, k) => Math.exp(-((k === 0 ? 0 : 2 * k - 0.5) ** 2) / (2 * reach * reach)) * (k === 0 ? 1 : 2))
  const total = weights.reduce((sum, weight, k) => sum + weight * (k === 0 ? 1 : 2), 0)
  return weights.map((weight) => weight / total)
}
const WEIGHTS = { near: bell(REACH.near), wide: bell(REACH.wide) }

/** Difumina en una dirección dos veces a la vez: poco en `r` y mucho en `g`. */
const blur = (read: (at: Node<'vec2'>) => Node<'vec2'>, step: Node<'vec2'>) =>
  Fn(() => {
    const sum = read(uv()).mul(vec2(WEIGHTS.near[0]!, WEIGHTS.wide[0]!)).toVar()
    for (let k = 1; k < TAPS; k++) {
      const shift = step.mul(2 * k - 0.5)
      sum.addAssign(read(uv().add(shift)).add(read(uv().sub(shift))).mul(vec2(WEIGHTS.near[k]!, WEIGHTS.wide[k]!)))
    }
    return vec4(sum, 0, 1)
  })()

/**
 * Resplandor solo de lo que da luz. El fuego se dibuja aparte, pequeño y sobre negro, y se
 * difumina a lo ancho y a lo alto. El nodo oficial (`BloomNode`) queda igual en llamas de
 * este tamaño, pero usa doce pases y cada uno tiene un coste fijo; aquí son tres.
 *
 * `depth` es la profundidad de la escena, para que no brille lo que está tapado.
 */
export function createGlow(scene: Scene, camera: PerspectiveCamera, depth: Texture) {
  const fire = pass(scene, camera, { samples: 0 })
  fire.name = 'Fuego'
  fire.setLayers(GLOWING)
  fire.setResolutionScale(SCALE)
  const scenery = perspectiveDepthToViewZ(depth.sample(screenUV).r, cameraNear, cameraFar)
  const shown = positionView.z.add(SLACK).greaterThan(scenery).select(1, 0)
  fire.contextNode = context({ scenery, getOutput: (color: Node<'vec4'>) => color.mul(shown) })
  const draw = fire.updateBefore.bind(fire)
  fire.updateBefore = (frame) => {
    const { background } = scene
    scene.background = BLACK
    draw(frame)
    scene.background = background
  }

  const options = { type: HalfFloatType, format: RGFormat, resolutionScale: SCALE, depthBuffer: false }
  const texel = uniform(vec2())
  const flat = rtt(blur((at) => fire.getTextureNode().sample(at).rr, vec2(texel.x, 0)), null, null, options)
  const halo = rtt(blur((at) => flat.sample(at).rg, vec2(0, texel.y)), null, null, options)
  const lit = uniform(1)
  /** La primera imagen lo calcula siempre: es cuando el motor apunta lo que hay que mantener al día. */
  let first = true

  return {
    /** La luz que hay que sumar a la imagen. */
    light: NEAR.mul(halo.r).add(WIDE.mul(halo.g)).mul(lit),
    /** Sin fuego a la vista no se calcula nada. */
    update(burning: boolean, width: number, height: number): void {
      texel.value.set(1 / Math.floor(width * SCALE), 1 / Math.floor(height * SCALE))
      lit.value = burning ? 1 : 0
      fire.updateBeforeType = flat.updateBeforeType = halo.updateBeforeType = burning || first ? NodeUpdateType.FRAME : NodeUpdateType.NONE
      first = false
    },
    dispose(): void {
      for (const item of [fire, flat, halo]) item.dispose()
    },
  }
}
