import { addComponent, addComponents, addEntity, createWorld, entityExists, hasComponent, query, removeComponent, removeEntity } from 'bitecs'
import unidades from '../data/unidades.json' with { type: 'json' }

export type UnitType = keyof typeof unidades
export const UNIT_TYPES = Object.keys(unidades) as UnitType[]
export const UNIT_STATS = UNIT_TYPES.map((type) => unidades[type])

/** Lo que está haciendo un aldeano. */
export const Task = { None: 0, Gather: 1, Farm: 2, Build: 3, Deliver: 4 } as const

/** Tope de unidades vivas a la vez, entre todos los bandos. */
export const MAX_UNITS = 4096

const floats = () => new Float32Array(MAX_UNITS)

/** Los datos de cada unidad, en listas paralelas: el número de la unidad es la posición en todas. */
const createComponents = () => ({
  Unit: { type: new Uint8Array(MAX_UNITS), player: new Uint8Array(MAX_UNITS), radius: floats() },
  /** En casillas; la `y` crece hacia el sur. */
  Position: { x: floats(), y: floats() },
  /** Hacia dónde mira, como vector de longitud 1. */
  Heading: { x: floats(), y: floats() },
  /** Casillas por segundo en la dirección en la que mira. */
  Speed: { now: floats() },
  /** Cómo estaba en el paso anterior: el dibujo muestra los momentos intermedios. */
  Previous: { x: floats(), y: floats(), headingX: floats(), headingY: floats() },
  Post: {
    /** El sitio que le toca en reposo y hacia dónde vigila. */
    x: floats(),
    y: floats(),
    faceX: floats(),
    faceY: floats(),
    /** Con qué grupo llegó. */
    group: new Uint32Array(MAX_UNITS),
    /** Pasos seguidos sin que la empujen, y pasos seguidos con empujones. */
    calm: new Uint8Array(MAX_UNITS),
    pressed: new Uint8Array(MAX_UNITS),
    /** Veces que ha intentado volver a su sitio y no la han dejado. */
    tries: new Uint8Array(MAX_UNITS),
    /** 1 si se quedó donde pudo: su sitio es donde la dejen. */
    loose: new Uint8Array(MAX_UNITS),
    /** Dónde se conformó. */
    restX: floats(),
    restY: floats(),
  },
  /** Solo lo llevan las que van de camino. */
  Moving: {
    /** Punto hacia el que anda ahora mismo. */
    aimX: floats(),
    aimY: floats(),
    /** 1 si el punto es ya el destino. */
    direct: new Uint8Array(MAX_UNITS),
    pace: floats(),
    /** Carril dentro del grupo: de 0, a la izquierda del todo, a 1. */
    lane: floats(),
    /** Ancho que ocupa el grupo si el terreno lo permite. */
    span: floats(),
    /** Ruta que sigue, o 0 si va en línea recta. */
    route: new Int32Array(MAX_UNITS),
    /** Giro de la ruta por el que va. */
    corner: new Uint16Array(MAX_UNITS),
    /** Lo que le queda, para que en los atascos pase antes quien va delante. */
    left: floats(),
    /** Lo que le quedaba en el último control, o -1 si ha cambiado de camino desde entonces. */
    mark: floats(),
    /** Paciencia gastada: sube un punto por segundo sin avanzar y baja otro al avanzar. */
    stuck: new Uint8Array(MAX_UNITS),
    /** Cuántas recibieron la misma orden. */
    crowd: new Uint16Array(MAX_UNITS),
    /** Radio que ocupa el grupo alrededor del destino: ahí dentro cada una va por su cuenta y, si no hay forma de seguir, se conforma. */
    near: floats(),
  },
  /** El trabajo de los aldeanos; en las demás unidades siempre está a cero. */
  Job: {
    /** Uno de `Task`. */
    task: new Uint8Array(MAX_UNITS),
    /** El recurso, la obra o el cultivo. */
    target: new Int32Array(MAX_UNITS),
    /** Su puesto, y la casilla que reserva para él, o -1. */
    x: floats(),
    y: floats(),
    cell: new Int32Array(MAX_UNITS),
    /** 1 si está en su puesto, trabajando. */
    busy: new Uint8Array(MAX_UNITS),
    /** Lo que lleva encima: posición en `RESOURCES` y cantidad. */
    kind: new Uint8Array(MAX_UNITS),
    load: new Uint8Array(MAX_UNITS),
    /** Milésimas de la unidad que está sacando. */
    work: new Uint16Array(MAX_UNITS),
    /** Edificio al que va a dejar la carga, o 0. */
    home: new Int32Array(MAX_UNITS),
    /** Intentos fallidos de llegar. */
    tries: new Uint8Array(MAX_UNITS),
    /** Lo que hará al acabar la obra: el recurso más uno, el cultivo en negativo, o 0. */
    after: new Int32Array(MAX_UNITS),
  },
})

/** Las unidades de una partida. */
export class Units {
  readonly data = createComponents()
  private readonly world = createWorld()
  private list: number[] = []
  private stale = false

  add(type: UnitType, player: number, x: number, y: number, faceX = 0, faceY = 1): number {
    const { Unit, Position, Heading, Speed, Previous, Post, Job } = this.data
    const id = addEntity(this.world)
    if (id >= MAX_UNITS) {
      removeEntity(this.world, id)
      throw new Error(`No caben más de ${MAX_UNITS - 1} unidades`)
    }
    addComponents(this.world, id, Unit, Position, Heading, Speed, Previous, Post, Job)
    Unit.type[id] = UNIT_TYPES.indexOf(type)
    Unit.player[id] = player
    Unit.radius[id] = unidades[type].radio
    Position.x[id] = Previous.x[id] = Post.x[id] = Post.restX[id] = x
    Position.y[id] = Previous.y[id] = Post.y[id] = Post.restY[id] = y
    Heading.x[id] = Previous.headingX[id] = Post.faceX[id] = faceX
    Heading.y[id] = Previous.headingY[id] = Post.faceY[id] = faceY
    Speed.now[id] = 0
    Post.group[id] = 0
    Post.calm[id] = 0
    Post.pressed[id] = 0
    Post.tries[id] = 0
    Post.loose[id] = 0
    for (const part of Object.values(Job)) part[id] = 0
    Job.cell[id] = -1
    this.stale = true
    return id
  }

  remove(id: number): void {
    removeEntity(this.world, id)
    this.stale = true
  }

  has(id: number): boolean {
    return entityExists(this.world, id)
  }

  /**
   * Todas las unidades, de menor a mayor número. bitECS las devuelve en un orden
   * que depende de las altas y bajas anteriores; así una partida cargada sigue
   * exactamente igual que la original.
   */
  get all(): readonly number[] {
    if (this.stale) {
      this.list = Array.from(query(this.world, [this.data.Unit])).sort((a, b) => a - b)
      this.stale = false
    }
    return this.list
  }

  /** De una lista, las que existen y son de un bando, sin repetir y de menor a mayor. */
  owned(ids: readonly number[], player: number): number[] {
    return [...new Set(ids)].filter((id) => this.has(id) && this.data.Unit.player[id] === player).sort((a, b) => a - b)
  }

  isMoving(id: number): boolean {
    return hasComponent(this.world, id, this.data.Moving)
  }

  startMoving(id: number): void {
    addComponent(this.world, id, this.data.Moving)
  }

  stopMoving(id: number): void {
    removeComponent(this.world, id, this.data.Moving)
  }

  copyToPrevious(): void {
    const { Position, Heading, Previous } = this.data
    Previous.x.set(Position.x)
    Previous.y.set(Position.y)
    Previous.headingX.set(Heading.x)
    Previous.headingY.set(Heading.y)
  }
}
