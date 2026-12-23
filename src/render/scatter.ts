import { Box3, Frustum, Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Vector3, type BufferGeometry, type Material, type PerspectiveCamera } from 'three/webgpu'
import { BORDER } from './landscape.ts'

export interface Placement {
  x: number
  y: number
  z: number
  scale: number
  /** Giro en radianes. */
  turn: number
  /** De 0 a 1: elige el tono dentro de la gama; en los estandartes, el jugador. */
  tint: number
  /** Estira solo la altura. */
  stretch: number
}

export interface LayerOptions {
  name: string
  castShadow?: boolean
}

interface Layer {
  mesh: Mesh<InstancedBufferGeometry>
  place: InstancedBufferAttribute
  look: InstancedBufferAttribute
  allPlace: Float32Array
  allLook: Float32Array
  /** Dónde empieza cada celda dentro de los datos ordenados. */
  start: Uint32Array
}

/** Casillas por lado de cada celda de recorte. */
const CELL = 16
/** Lo que está fuera de la pantalla también puede dar sombra dentro. */
const SHADOW_REACH = 5

/**
 * Dibuja miles de copias de cada modelo de una vez.
 *
 * El mapa se divide en celdas y a la GPU solo se le mandan las que ve la cámara;
 * la lista se rehace únicamente cuando cambia el conjunto de celdas visibles.
 */
export class Scatter {
  readonly group = new Group()
  private layers: Layer[] = []
  private readonly perSide: number
  private readonly boxes: Box3[] = []
  private visibleCells: Uint8Array
  private readonly frustum = new Frustum()
  private readonly viewProjection = new Matrix4()
  /** Copias que se están dibujando ahora mismo. */
  drawn = 0

  constructor(total: number, maxHeight: number) {
    this.group.name = 'Objetos'
    this.group.matrixAutoUpdate = false
    this.perSide = Math.ceil(total / CELL)
    this.visibleCells = new Uint8Array(this.perSide * this.perSide).fill(2)
    for (let cy = 0; cy < this.perSide; cy++) {
      for (let cx = 0; cx < this.perSide; cx++) {
        const x = cx * CELL - BORDER
        const z = cy * CELL - BORDER
        this.boxes.push(new Box3(new Vector3(x - SHADOW_REACH, -1, z - SHADOW_REACH), new Vector3(x + CELL + SHADOW_REACH, maxHeight + 4, z + CELL + SHADOW_REACH)))
      }
    }
  }

  private cellOf(p: Placement): number {
    const cx = Math.min(this.perSide - 1, Math.max(0, Math.floor((p.x + BORDER) / CELL)))
    const cy = Math.min(this.perSide - 1, Math.max(0, Math.floor((p.z + BORDER) / CELL)))
    return cy * this.perSide + cx
  }

  addLayer(source: BufferGeometry, material: Material, placements: readonly Placement[], { name, castShadow = true }: LayerOptions): void {
    if (placements.length === 0) return
    const cells = this.perSide * this.perSide
    const start = new Uint32Array(cells + 1)
    for (const p of placements) start[this.cellOf(p) + 1]!++
    for (let c = 0; c < cells; c++) start[c + 1]! += start[c]!

    const next = start.slice()
    const allPlace = new Float32Array(placements.length * 4)
    const allLook = new Float32Array(placements.length * 4)
    for (const p of placements) {
      const k = next[this.cellOf(p)]!++ * 4
      allPlace.set([p.x, p.y, p.z, p.scale], k)
      allLook.set([Math.cos(p.turn), Math.sin(p.turn), p.tint, p.stretch], k)
    }

    const geometry = new InstancedBufferGeometry()
    if (source.index) geometry.setIndex(source.index)
    for (const [key, attribute] of Object.entries(source.attributes)) if (key === 'position' || key === 'normal' || key === 'color') geometry.setAttribute(key, attribute)
    const place = new InstancedBufferAttribute(new Float32Array(allPlace.length), 4)
    const look = new InstancedBufferAttribute(new Float32Array(allLook.length), 4)
    geometry.setAttribute('place', place)
    geometry.setAttribute('look', look)
    geometry.instanceCount = 0

    const mesh = new Mesh(geometry, material)
    mesh.name = name
    mesh.castShadow = castShadow
    mesh.receiveShadow = true
    mesh.frustumCulled = false
    mesh.matrixAutoUpdate = false
    this.group.add(mesh)
    this.layers.push({ mesh, place, look, allPlace, allLook, start })
  }

  /** Decide qué se ve. Se llama en cada fotograma y casi siempre termina sin hacer nada. */
  update(camera: PerspectiveCamera): void {
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem)
    let changed = false
    for (let c = 0; c < this.boxes.length; c++) {
      const seen = this.frustum.intersectsBox(this.boxes[c]!) ? 1 : 0
      if (this.visibleCells[c] !== seen) {
        this.visibleCells[c] = seen
        changed = true
      }
    }
    if (!changed) return

    this.drawn = 0
    for (const layer of this.layers) {
      let count = 0
      for (let c = 0; c < this.visibleCells.length; c++) {
        if (!this.visibleCells[c]) continue
        const from = layer.start[c]! * 4
        const to = layer.start[c + 1]! * 4
        if (from === to) continue
        layer.place.array.set(layer.allPlace.subarray(from, to), count)
        layer.look.array.set(layer.allLook.subarray(from, to), count)
        count += to - from
      }
      layer.mesh.geometry.instanceCount = count / 4
      layer.mesh.visible = count > 0
      this.drawn += count / 4
      for (const attribute of [layer.place, layer.look]) {
        attribute.clearUpdateRanges()
        attribute.addUpdateRange(0, count)
        attribute.needsUpdate = true
      }
    }
  }

  dispose(): void {
    // La forma del modelo es compartida; aquí solo se liberan las listas propias.
    for (const layer of this.layers) layer.mesh.geometry.dispose()
    this.layers = []
    this.group.clear()
  }
}
