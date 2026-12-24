import { MeshBasicNodeMaterial, RenderPipeline, UnsignedByteType, Vector2, type Node, type PerspectiveCamera, type Scene, type TextureNode, type WebGPURenderer } from 'three/webgpu'
import { context, mrt, normalView, packNormalToRGB, pass, sample, screenUV, unpackRGBToNormal, vec4 } from 'three/tsl'
import { ssao } from 'three/addons/tsl/display/SSAONode.js'
import { createGlow } from './glow.ts'
import { WHOLE } from './layers.ts'
import type { Mist } from './mist.ts'
import type { Quality } from './quality.ts'

export interface Pipeline {
  /** `burning` dice si hay algo ardiendo a la vista; `mist`, cuánta niebla hay, y `height`, a qué altura está la cámara. */
  render(burning: boolean, mist: number, height: number): void
  dispose(): void
}

/** Encadena los pases que hacen falta para una imagen, según la calidad. `createMist` prepara la niebla de los valles, si la hay. */
export function createPipeline(renderer: WebGPURenderer, scene: Scene, camera: PerspectiveCamera, quality: Quality, createMist: ((depth: TextureNode) => Mist) | null): Pipeline {
  const pipeline = new RenderPipeline(renderer)
  const color = pass(scene, camera, { samples: quality.suavizado ? 4 : 0 })
  const extra: { dispose(): void }[] = [color]
  const size = new Vector2()
  let image: Node<'vec4'> = color
  let depth = color.getTextureNode('depth')

  if (quality.oclusion || quality.contorno) {
    // Primer pase barato, solo con profundidad y orientación, para saber dónde hay bordes y rincones.
    const before = pass(scene, camera, { type: UnsignedByteType })
    before.transparent = false
    before.setLayers(WHOLE)
    const flat = new MeshBasicNodeMaterial()
    flat.name = 'Orientación'
    before.overrideMaterial = flat
    before.setMRT(mrt({ output: packNormalToRGB(normalView) }))
    extra.push(before, flat)
    // Esta profundidad ya está lista para leerse; la de la imagen suavizada hay que descomprimirla.
    depth = before.getTextureNode('depth')
    // Lo que se cuenta aquí lo leen los materiales al dibujarse en la imagen.
    const facts: Record<string, unknown> = {}
    if (quality.contorno) facts.scenery = depth
    if (quality.oclusion) {
      const normal = sample((uv) => unpackRGBToNormal(before.getTextureNode().sample(uv).rgb))
      const ao = ssao(depth, normal as never, camera)
      ao.radius.value = 0.9
      ao.intensity.value = 2.1
      facts.ao = ao.getTextureNode().sample(screenUV).r
      extra.push(ao)
    }
    color.contextNode = context(facts)
  }

  const mist = createMist?.(depth) ?? null
  if (mist) {
    image = vec4(mist.over(color.rgb), 1)
    extra.push(mist)
  }
  const glow = quality.resplandor ? createGlow(scene, camera, depth) : null
  if (glow) {
    image = vec4(image.rgb.add(glow.light), 1)
    extra.push(glow)
  }

  pipeline.outputNode = image
  return {
    render(burning, amount, height) {
      renderer.getDrawingBufferSize(size)
      mist?.update(amount, height, size.x, size.y)
      glow?.update(burning, size.x, size.y)
      pipeline.render()
    },
    dispose() {
      pipeline.dispose()
      for (const item of extra) item.dispose()
    },
  }
}
