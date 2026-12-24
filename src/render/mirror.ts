import { Color, type NodeFrame, type PerspectiveCamera, type Scene, type WebGPURenderer } from 'three/webgpu'
import { reflector } from 'three/tsl'
import type { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import { SIGN_LAYER } from './layers.ts'

/** Parte de la resolución a la que se dibuja: con las ondas no se nota. */
const SCALE = 0.5
const NOTHING = new Color(0, 0, 0)

/**
 * Espejo a la altura del agua: dibuja la escena otra vez, vista desde debajo, y solo cuando hay
 * agua a la vista. Donde no hay nada que reflejar queda transparente, para poner el cielo.
 */
export function createMirror(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, csm: CSMShadowNode | null) {
  const mirror = reflector({ resolutionScale: SCALE, bounces: false })
  mirror.target.rotateX(-Math.PI / 2)
  mirror.target.updateMatrixWorld()
  const { reflector: base } = mirror
  base.getVirtualCamera(camera).layers.disable(SIGN_LAYER)

  // Lo que la imagen principal cuenta a los materiales, como los rincones, no vale para el reflejo.
  const { contextNode: plain } = renderer
  const clear = new Color()
  const draw = base.updateBefore.bind(base)
  base.updateBefore = (frame: NodeFrame) => {
    const { background } = scene
    const { contextNode } = renderer
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(clear as never)
    scene.background = null
    renderer.contextNode = plain
    renderer.setClearColor(NOTHING, 0)
    // Las sombras de esta imagen ya están hechas.
    for (const { shadow } of csm?.lights ?? []) shadow!.autoUpdate = false
    const drawn = draw(frame)
    for (const { shadow } of csm?.lights ?? []) shadow!.autoUpdate = true
    renderer.setClearColor(clear, alpha)
    renderer.contextNode = contextNode
    scene.background = background
    return drawn
  }
  return mirror
}

export type Mirror = ReturnType<typeof createMirror>
