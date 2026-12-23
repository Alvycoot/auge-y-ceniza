import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  HemisphereLight,
  MeshBasicNodeMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  Raycaster,
  RenderPipeline,
  Scene,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGPURenderer,
  type Mesh,
  type Object3D,
  type OrthographicCamera,
} from 'three/webgpu'
import { builtinAOContext, fog, mrt, normalView, packNormalToRGB, pass, positionWorld, sample, screenUV, smoothstep, texture, unpackRGBToNormal, vec3 } from 'three/tsl'
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import { ssao } from 'three/addons/tsl/display/SSAONode.js'
import camara from '../data/camara.json' with { type: 'json' }
import ambientes from '../data/ambientes.json'
import { SHADOW_PRESETS, type Quality } from './quality.ts'
import type { GameMap } from '../sim/map/types.ts'
import type { Assets } from './assets.ts'
import { CameraRig } from './camera-rig.ts'
import { BORDER, createLandscape, type Landscape } from './landscape.ts'
import { createProps, type Props } from './props.ts'
import { createTerrain, type Ambience } from './terrain.ts'
import { createWater } from './water.ts'
import { rgb } from './tsl.ts'

/** El sol viene de la izquierda y un poco por detrás de la cámara: lo que mira al jugador queda iluminado. */
const SUN = new Vector3(-0.74, 0.92, 0.34).normalize()

/** Todo lo que depende del mapa y de la calidad; se rehace entero cuando cambian. */
interface World {
  land: Landscape
  scene: Scene
  props: Props
  csm: CSMShadowNode | null
  pipeline: RenderPipeline
  dispose(): void
}

/** Dibuja el mapa. No decide nada del juego: solo enseña lo que le dan. */
export class View {
  readonly renderer: WebGPURenderer
  readonly camera = new PerspectiveCamera(camara.campoVision, 1, 1, 400)
  rig: CameraRig | null = null
  private world: World | null = null
  private quality: Quality
  private readonly assets: Assets
  private readonly canvas: HTMLCanvasElement
  private readonly raycaster = new Raycaster()
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0)
  private lastNear = 0
  private lastFar = 0
  /** Tamaño fijo en píxeles reales, para medir siempre en las mismas condiciones. */
  private fixedSize: Vector2 | null = null

  private constructor(canvas: HTMLCanvasElement, assets: Assets, quality: Quality) {
    this.canvas = canvas
    this.assets = assets
    this.quality = quality
    // Con «?webgl» en la dirección se fuerza el modo de compatibilidad, para poder probarlo.
    const forceWebGL = new URLSearchParams(location.search).has('webgl')
    this.renderer = new WebGPURenderer({ canvas, powerPreference: 'high-performance', alpha: false, forceWebGL })
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.12
    // Los fotogramas los cuenta `render`: así un lote de medición hace el mismo trabajo que el juego.
    this.renderer.frameAutoUpdate = false
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
  }

  static async create(canvas: HTMLCanvasElement, assets: Assets, quality: Quality): Promise<View> {
    const view = new View(canvas, assets, quality)
    await view.renderer.init()
    view.resize()
    return view
  }

  get usesWebGPU(): boolean {
    return (this.renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true
  }

  setMap(map: GameMap): void {
    const land = createLandscape(map)
    const previous = this.world?.land
    this.rig = new CameraRig({ size: map.size, maxHeight: land.maxHeight, heightAt: land.heightAt })
    this.build(land)
    previous?.dispose()
  }

  setQuality(quality: Quality): void {
    this.quality = quality
    this.resize()
    if (this.world) this.build(this.world.land)
  }

  /** Objetos añadidos desde fuera (por ahora, las figuras de la prueba de rendimiento). */
  add(object: Object3D): void {
    this.world?.scene.add(object)
  }

  get landscape(): Landscape | null {
    return this.world?.land ?? null
  }

  private build(land: Landscape): void {
    this.world?.dispose()
    const { quality, assets } = this
    const ambience = ambientes[land.map.settings.tipo] as Ambience
    const scene = new Scene()
    scene.background = new Color(ambience.luz.bruma)
    scene.fogNode = borderMist(land, assets, ambience)

    const sun = new DirectionalLight(ambience.luz.sol, ambience.luz.intensidad)
    const center = new Vector3(land.map.size / 2, 0, land.map.size / 2)
    sun.position.copy(center).addScaledVector(SUN, 100)
    sun.target.position.copy(center)
    scene.add(sun, sun.target, new HemisphereLight(ambience.luz.cielo, ambience.luz.rebote, ambience.luz.ambiente))
    const csm = this.setupShadows(sun, quality.sombras)

    const terrain = createTerrain(land, assets, ambience, { relief: quality.relieve })
    const water = createWater(land, assets, ambience)
    const props = createProps(land, assets, ambience, { relief: quality.relieve, detail: quality.detalle })
    scene.add(terrain, props.scatter.group)
    if (water) scene.add(water)

    const { pipeline, dispose: disposePipeline } = this.setupPipeline(scene, quality)
    this.world = {
      land,
      scene,
      props,
      csm,
      pipeline,
      dispose() {
        disposePipeline()
        disposeShadows(csm)
        sun.dispose()
        props.dispose()
        const materials = new Set<{ dispose(): void }>()
        for (const object of [...terrain.children, ...(water ? [water] : [])] as Mesh[]) {
          object.geometry.dispose()
          materials.add(object.material as unknown as { dispose(): void })
        }
        for (const material of materials) material.dispose()
      },
    }
    this.lastNear = this.lastFar = 0
  }

  /** Sombras en cascada: finas cerca de la cámara y más gruesas a lo lejos. */
  private setupShadows(sun: DirectionalLight, level: number): CSMShadowNode | null {
    const { cascadas, tamano } = SHADOW_PRESETS[level]!
    if (cascadas === 0) return null
    sun.castShadow = true
    sun.shadow.mapSize.set(tamano, tamano)
    sun.shadow.camera.near = 0.5
    sun.shadow.camera.far = 320
    sun.shadow.bias = -0.00025
    sun.shadow.radius = 2.2
    const csm = new CSMShadowNode(sun, { cascades: cascadas, maxFar: 1000, mode: 'practical', lightMargin: 60 })
    csm.fade = cascadas > 1
    ;(sun.shadow as unknown as { shadowNode: CSMShadowNode }).shadowNode = csm
    return csm
  }

  private setupPipeline(scene: Scene, quality: Quality): { pipeline: RenderPipeline; dispose(): void } {
    const pipeline = new RenderPipeline(this.renderer)
    const color = pass(scene, this.camera, { samples: quality.suavizado ? 4 : 0 })
    const extra: { dispose(): void }[] = [color]

    if (quality.oclusion) {
      // Primer pase barato, solo con profundidad y orientación, para saber dónde hay rincones.
      const before = pass(scene, this.camera, { type: UnsignedByteType })
      before.transparent = false
      const flat = new MeshBasicNodeMaterial()
      flat.name = 'Orientación'
      before.overrideMaterial = flat
      before.setMRT(mrt({ output: packNormalToRGB(normalView) }))
      const normal = sample((uv) => unpackRGBToNormal(before.getTextureNode().sample(uv).rgb))
      const ao = ssao(before.getTextureNode('depth'), normal as never, this.camera)
      ao.radius.value = 0.9
      ao.intensity.value = 2.1
      color.contextNode = builtinAOContext(ao.getTextureNode().sample(screenUV).r)
      extra.push(before, ao, flat)
    }
    pipeline.outputNode = color
    return {
      pipeline,
      dispose() {
        pipeline.dispose()
        for (const item of extra) item.dispose()
      },
    }
  }

  /** Ajusta el lienzo a la ventana sin pasar del máximo de líneas de la calidad elegida. */
  resize(): void {
    const { clientWidth, clientHeight } = this.canvas
    if (this.fixedSize) {
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(this.fixedSize.x, this.fixedSize.y, false)
      this.camera.aspect = this.fixedSize.x / this.fixedSize.y
    } else {
      if (clientWidth === 0 || clientHeight === 0) return
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.lineas / clientHeight))
      this.renderer.setSize(clientWidth, clientHeight, false)
      this.camera.aspect = clientWidth / clientHeight
    }
    this.camera.updateProjectionMatrix()
    this.lastNear = this.lastFar = 0
  }

  setFixedSize(size: Vector2 | null): void {
    this.fixedSize = size
    this.resize()
  }

  /** Dibuja un fotograma. `dt` son los segundos desde el anterior. */
  render(dt: number): void {
    const { world, rig, camera } = this
    if (!world || !rig) return
    this.renderer.updateFrame(dt)
    rig.update(dt)
    const pose = rig.pose()
    camera.position.set(pose.position.x, pose.position.y, pose.position.z)
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z)
    camera.updateMatrixWorld()
    if (Math.abs(pose.near - this.lastNear) > 0.02 || Math.abs(pose.far - this.lastFar) > 0.05) {
      camera.near = this.lastNear = pose.near
      camera.far = this.lastFar = pose.far
      camera.updateProjectionMatrix()
      world.csm?.updateFrustums()
    }
    if (world.csm) adjustShadowBias(world.csm)
    world.props.scatter.update(camera)
    world.pipeline.render()
  }

  /** Punto del suelo bajo una posición de la pantalla (de 0 a 1). */
  groundAt(u: number, v: number): { x: number; z: number } | null {
    this.raycaster.setFromCamera(new Vector2(u * 2 - 1, 1 - v * 2), this.camera)
    const hit = this.raycaster.ray.intersectPlane(this.ground, new Vector3())
    return hit ? { x: hit.x, z: hit.z } : null
  }

  get drawnObjects(): number {
    return this.world?.props.scatter.drawn ?? 0
  }

  dispose(): void {
    this.world?.dispose()
    this.world?.land.dispose()
    this.world = null
    this.renderer.dispose()
  }
}

/**
 * Cuanto más terreno cubre cada punto del mapa de sombras, más margen hace falta
 * para que las laderas no se manchen con su propia sombra.
 */
function adjustShadowBias(csm: CSMShadowNode): void {
  for (const { shadow } of csm.lights) {
    const { left, right } = shadow!.camera as OrthographicCamera
    shadow!.normalBias = 0.015 + ((right - left) / shadow!.mapSize.width) * 1.6
  }
}

/** Three.js r188 no libera los mapas de sombra de cada cascada: son decenas de megas por mapa. */
function disposeShadows(csm: CSMShadowNode | null): void {
  if (!csm) return
  for (const node of (csm as unknown as { _shadowNodes: { dispose(): void }[] })._shadowNodes) node.dispose()
  csm.dispose()
}

/** Bruma que se traga el paisaje fuera del mapa y deja claro dónde acaba. */
function borderMist(land: Landscape, assets: Assets, ambience: Ambience) {
  const half = land.map.size / 2
  const p = positionWorld.xz
  const out = p.sub(half).abs().sub(half)
  const drift = texture(assets.noise, p.mul(1 / 47)).x.mul(0.6).add(texture(assets.noise, p.mul(1 / 17)).y.mul(0.4))
  const distance = out.x.max(out.y).add(drift.sub(0.5).mul(9))
  const amount = smoothstep(-1.5, BORDER * 0.66, distance)
  return fog(vec3(rgb(ambience.luz.bruma)), amount)
}
