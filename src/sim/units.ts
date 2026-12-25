import { addComponent, addComponents, addEntity, createEntityIndex, createWorld, entityExists, hasComponent, query, removeComponent, removeEntity } from 'bitecs'
import unidades from '../data/unidades.json' with { type: 'json' }
import type { Armour, TargetClass, Weapon } from './combat/weapons.ts'

export type UnitType = keyof typeof unidades
export const UNIT_TYPES = Object.keys(unidades) as UnitType[]

export interface UnitStats {
  nombre: string
  plural: string
  descripcion: string
  /** La única que puede entrenarla; si no se dice, todas. */
  civilizacion?: string
  /** Medidas, en casillas. */
  radio: number
  /** Hasta dónde llega de alto, con lo que lleve: ahí se le puede pulsar, y encima va su barra de vida. */
  alto: number
  /** Casillas y vueltas por segundo. */
  velocidad: number
  giro: number
  /** Fila que ocupa en la formación; la 0 va delante. */
  fila: number
  /** Edad que la desbloquea; 0 es la primera. */
  edad: number
  coste: { comida?: number; madera?: number; oro?: number; piedra?: number }
  /** Segundos que tarda en entrenarse. */
  tiempo: number
  /** Habitantes que cuenta. */
  plazas: number
  /** Cuántas puede tener a la vez cada bando, contando las que están en cola; si no se dice, las que quiera. */
  tope?: number
  clase: Exclude<TargetClass, 'edificio'>
  vida: number
  /** Casillas que alcanza a ver. */
  vista: number
  defensa: Armour
  arma: Weapon
}

export const UNIT_STATS = UNIT_TYPES.map((type) => unidades[type] as UnitStats)
/** Por tipo, si es de los que no salen a pelear. */
export const CIVIL: readonly boolean[] = UNIT_STATS.map(({ clase }) => clase === 'civil')
export type Civilian = 'aldeano' | 'carreta' | 'explorador'
/** Por tipo, si puede hacer daño, aunque solo sea cuando se lo mandan. */
export const ARMED: readonly boolean[] = UNIT_STATS.map(({ arma }) => arma.dano > 0)

/** Lo que está haciendo un aldeano. */
export const Task = { None: 0, Gather: 1, Farm: 2, Build: 3, Deliver: 4 } as const

/** Qué hace cada una cuando hay rivales cerca. */
export const Stance = {
  /** Quieta: ataca a quien se acerque y después vuelve a su sitio. */
  Guard: 0,
  /** Solo anda, pase lo que pase. */
  Walk: 1,
  /** Avanza y se para a pelear con lo que encuentre. */
  Advance: 2,
  /** Va a por un objetivo concreto. */
  Strike: 3,
} as const

/** Tope de unidades vivas a la vez, entre todos los bandos. */
export const MAX_UNITS = 4096

type Numbers = Uint8Array | Uint16Array | Uint32Array | Int32Array | Float32Array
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
    /** 1 si está plantada peleando: no cede el sitio. */
    firm: new Uint8Array(MAX_UNITS),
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
    /** 1 si va detrás de alguien: su destino cambia a cada paso. */
    chase: new Uint8Array(MAX_UNITS),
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
    /** 1 si ya se ha puesto a lo último que se le mandó: al dejar la carga habrá cumplido. */
    worked: new Uint8Array(MAX_UNITS),
  },
  /** Vida que le queda. */
  Health: { now: new Uint16Array(MAX_UNITS) },
  Fight: {
    /** Una de `Stance`. */
    stance: new Uint8Array(MAX_UNITS),
    /** A quién ataca: una unidad, un edificio en negativo, o 0. */
    foe: new Int32Array(MAX_UNITS),
    /** Pasos que faltan para que caiga el golpe que ha empezado, y para poder dar otro. */
    wind: new Uint8Array(MAX_UNITS),
    rest: new Uint8Array(MAX_UNITS),
    /** Golpes empezados: con esto sabe el dibujo cuándo hay uno nuevo. */
    swings: new Uint8Array(MAX_UNITS),
    /** 1 si ha dejado su sitio, o su marcha, para pelear. */
    out: new Uint8Array(MAX_UNITS),
    /** Adónde volverá después y hacia dónde mirará. */
    homeX: floats(),
    homeY: floats(),
    faceX: floats(),
    faceY: floats(),
    /** Marcha con la que avanzaba, o 0, y su carril en ella. */
    order: new Uint32Array(MAX_UNITS),
    lane: floats(),
    /** Desde dónde ataca, medido desde el centro del objetivo. `placed` vale 0 si no ha encontrado hueco. */
    offX: floats(),
    offY: floats(),
    placed: new Uint8Array(MAX_UNITS),
    /** Lo más cerca que ha estado de su objetivo, y pasos que lleva sin mejorarlo. */
    best: floats(),
    bored: new Uint8Array(MAX_UNITS),
    /** Objetivo al que no ha podido llegar y paso hasta el que no lo vuelve a intentar. */
    shun: new Int32Array(MAX_UNITS),
    until: new Uint32Array(MAX_UNITS),
  },
})

/** Las unidades, tal como se guardan para seguir otro día. */
export interface SavedUnits {
  /** Los números de las que hay, de menor a mayor. */
  ids: number[]
  /** Los números libres, en el orden en que se volverán a repartir. */
  free: number[]
  /** Las que van de camino. */
  moving: number[]
  /** Los mismos datos que `Units.data`, solo de las que hay y en el orden de `ids`. */
  data: Record<string, Record<string, ArrayLike<number>>>
}

/** Las unidades de una partida. */
export class Units {
  readonly data = createComponents()
  /** De aquí saca bitECS los números: guardándolo, la siguiente en nacer lleva el que le habría tocado. */
  private readonly numbers = createEntityIndex()
  private readonly world = createWorld(this.numbers)
  private list: number[] = []
  private stale = false

  /** Le pone todos los datos menos `Moving`, que solo lo llevan las que andan. */
  private equip(id: number): void {
    const { Unit, Position, Heading, Speed, Previous, Post, Job, Health, Fight } = this.data
    addComponents(this.world, id, Unit, Position, Heading, Speed, Previous, Post, Job, Health, Fight)
  }

  add(type: UnitType, player: number, x: number, y: number, faceX = 0, faceY = 1): number {
    const { Unit, Position, Heading, Speed, Previous, Post, Job, Health, Fight } = this.data
    const id = addEntity(this.world)
    if (id >= MAX_UNITS) {
      removeEntity(this.world, id)
      throw new Error(`No caben más de ${MAX_UNITS - 1} unidades`)
    }
    this.equip(id)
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
    Post.firm[id] = 0
    for (const part of [...Object.values(Job), ...Object.values(Fight)]) part[id] = 0
    Job.cell[id] = -1
    Health.now[id] = unidades[type].vida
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

  save(): SavedUnits {
    const ids = [...this.all]
    const { dense, aliveCount } = this.numbers
    const pick = (list: Numbers) => {
      const kept = list.slice(0, ids.length)
      for (const [k, id] of ids.entries()) kept[k] = list[id]!
      return kept
    }
    const pickAll = (part: Record<string, Numbers>) => Object.fromEntries(Object.entries(part).map(([name, list]) => [name, pick(list)]))
    return { ids, free: dense.slice(aliveCount), moving: ids.filter((id) => this.isMoving(id)), data: Object.fromEntries(Object.entries(this.data).map(([name, part]) => [name, pickAll(part)])) }
  }

  /** Solo vale recién creada, sin ninguna unidad todavía. */
  load({ ids, free, moving, data }: SavedUnits): void {
    // Se reparten todos los números y se devuelven los libres: el último en devolverse es el primero que se reutiliza.
    for (let k = ids.length + free.length; k > 0; k--) addEntity(this.world)
    for (const id of free.toReversed()) removeEntity(this.world, id)
    for (const id of ids) this.equip(id)
    for (const id of moving) this.startMoving(id)
    for (const [name, part] of Object.entries(this.data) as [string, Record<string, Numbers>][]) {
      for (const [field, list] of Object.entries(part)) {
        const saved = data[name]?.[field]
        if (saved) for (const [k, id] of ids.entries()) list[id] = saved[k]!
      }
    }
    this.stale = true
  }

  copyToPrevious(): void {
    const { Position, Heading, Previous } = this.data
    Previous.x.set(Position.x)
    Previous.y.set(Position.y)
    Previous.headingX.set(Heading.x)
    Previous.headingY.set(Heading.y)
  }
}
