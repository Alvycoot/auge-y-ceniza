import { Group, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, Vector3, type BufferGeometry, type Material } from 'three/webgpu'

/** Segundos que dura cada parte: caer, quedarse en el suelo y hundirse. */
const FALL = 1.1
const REST = 0.7
const SINK = 0.9
/** Segundos que tarda en encogerse lo que no cae. */
const SHRINK = 0.45
const MOST = 24

interface Item {
  mesh: Mesh
  foot: Vector3
  /** Eje sobre el que cae, o `null` si solo se encoge. */
  axis: Vector3 | null
  age: number
}

/** Árboles que caen al talarlos y minas y matas que desaparecen al agotarse. */
export class Falling {
  readonly group = new Group()
  private items: Item[] = []

  constructor() {
    this.group.name = 'Recursos agotados'
    this.group.matrixAutoUpdate = false
  }

  /** `place` y `look` son los datos con los que se dibujaba la copia dentro de su capa. */
  add(source: BufferGeometry, material: Material, place: Float32Array, look: Float32Array, falls: boolean): void {
    if (this.items.length >= MOST) return
    const geometry = new InstancedBufferGeometry()
    if (source.index) geometry.setIndex(source.index)
    for (const key of ['position', 'normal', 'color']) if (source.hasAttribute(key)) geometry.setAttribute(key, source.getAttribute(key))
    geometry.setAttribute('place', new InstancedBufferAttribute(place.slice(), 4))
    geometry.setAttribute('look', new InstancedBufferAttribute(look.slice(), 4))
    geometry.instanceCount = 1
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    mesh.frustumCulled = mesh.matrixAutoUpdate = false
    this.group.add(mesh)
    // Cae hacia donde lo lleve su propio giro: así no van todos al mismo lado.
    this.items.push({ mesh, foot: new Vector3(place[0], place[1], place[2]), axis: falls ? new Vector3(look[0], 0, look[1]) : null, age: 0 })
  }

  update(dt: number): void {
    if (this.items.length === 0) return
    const turn = new Matrix4()
    const back = new Matrix4()
    this.items = this.items.filter(({ mesh, foot, axis, ...item }, k) => {
      const age = (this.items[k]!.age = item.age + dt)
      const over = age > (axis ? FALL + REST + SINK : SHRINK)
      if (over) {
        this.group.remove(mesh)
        mesh.geometry.dispose()
        return false
      }
      if (axis) {
        const t = Math.min(1, age / FALL)
        // Empieza despacio, coge velocidad y bota un poco al dar en el suelo.
        const bounce = age > FALL ? Math.max(0, Math.sin((age - FALL) * 11)) * Math.max(0, 0.3 - (age - FALL)) * 0.25 : 0
        turn.makeRotationAxis(axis, t * t * t * 1.52 - bounce)
        mesh.matrix.makeTranslation(foot.x, foot.y - Math.max(0, (age - FALL - REST) / SINK) * 1.1, foot.z)
      } else {
        const size = 1 - age / SHRINK
        turn.makeScale(size, size, size)
        mesh.matrix.makeTranslation(foot)
      }
      mesh.matrix.multiply(turn).multiply(back.makeTranslation(-foot.x, -foot.y, -foot.z))
      mesh.matrixWorldNeedsUpdate = true
      return true
    })
  }

  /** Quita de golpe lo que quede a medias. */
  clear(): void {
    for (const { mesh } of this.items) mesh.geometry.dispose()
    this.items = []
    this.group.clear()
  }
}
