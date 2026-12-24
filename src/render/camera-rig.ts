import camara from '../data/camara.json' with { type: 'json' }
import { clamp, lerp } from '../sim/maths.ts'

const RAD = Math.PI / 180

/** Lo que necesita la cámara 3D para colocarse. */
export interface CameraPose {
  position: { x: number; y: number; z: number }
  target: { x: number; y: number; z: number }
  near: number
  far: number
}

export interface Terrain {
  size: number
  /** Altura máxima de lo que se dibuja, para no recortar las cimas. */
  maxHeight: number
  heightAt(x: number, z: number): number
}

/**
 * Cámara de estrategia: mira siempre al norte, se desplaza sobre el mapa y al
 * acercarse se inclina. No sabe nada de Three.js, así que se puede probar sola.
 */
export class CameraRig {
  /** Punto del suelo al que mira. */
  x: number
  z: number
  /** 0 es lo más cerca y 1 lo más lejos al jugar; la vista general pasa de 1. */
  zoom: number
  private goalX: number
  private goalZ: number
  private goalZoom: number
  private groundY = 0
  private readonly terrain: Terrain

  constructor(terrain: Terrain) {
    this.terrain = terrain
    this.x = this.goalX = terrain.size / 2
    this.z = this.goalZ = terrain.size / 2
    this.zoom = this.goalZoom = CameraRig.zoomFor(camara.distancia.inicio)
    this.groundY = this.groundBelow()
  }

  static distanceFor(zoom: number): number {
    const { cerca, lejos } = camara.distancia
    return cerca * (lejos / cerca) ** zoom
  }

  static zoomFor(distance: number): number {
    const { cerca, lejos } = camara.distancia
    return Math.max(0, Math.log(distance / cerca) / Math.log(lejos / cerca))
  }

  get distance(): number {
    return CameraRig.distanceFor(this.zoom)
  }

  /** Inclinación en radianes: de lejos se mira más desde arriba. */
  get pitch(): number {
    const { cerca, lejos } = camara.inclinacion
    return lerp(cerca, lejos, Math.min(1, this.zoom) ** 0.75) * RAD
  }

  /** Mueve la vista. Los valores van de -1 a 1 y la velocidad depende del zoom. */
  pan(right: number, down: number, dt: number): void {
    const length = Math.sqrt(right * right + down * down)
    if (length === 0) return
    const speed = (camara.velocidad * CameraRig.distanceFor(this.goalZoom) * dt) / Math.max(1, length)
    this.goalX += right * speed
    this.goalZ += down * speed
    this.clampGoal()
  }

  /** Acerca o aleja dejando quieto el punto del suelo que hay bajo el cursor. */
  zoomBy(steps: number, anchor?: { x: number; z: number }): void {
    const before = CameraRig.distanceFor(this.goalZoom)
    this.goalZoom = clamp(this.goalZoom + steps * camara.pasoRueda, 0, 1)
    if (!anchor) return
    const ratio = CameraRig.distanceFor(this.goalZoom) / before
    this.goalX = anchor.x + (this.goalX - anchor.x) * ratio
    this.goalZ = anchor.z + (this.goalZ - anchor.z) * ratio
    this.clampGoal()
  }

  /** Encuadra el mapa entero dejando libre el ancho de los paneles (en partes de pantalla). */
  overview(aspect: number, left: number, right: number, instant = false): void {
    const { size } = this.terrain
    const half = Math.tan((camara.campoVision / 2) * RAD)
    const pitch = camara.inclinacion.lejos * RAD
    const free = Math.max(0.3, 1 - left - right)
    // Tiene que caber a lo ancho y también a lo alto, que se ve en escorzo.
    const byWidth = (size * 1.12) / (2 * half * aspect * free)
    const byHeight = (size * Math.sin(pitch) * 1.12) / (2 * half)
    const distance = Math.max(byWidth, byHeight)
    // Lo cercano se ve más grande: se baja la mira para que sobre lo mismo arriba que abajo.
    const lean = Math.cos(pitch)
    const south = (Math.sqrt(distance * distance + (size * lean) ** 2) - distance) / (2 * lean)
    this.goalX = size / 2 - (left - right) * half * aspect * distance
    this.goalZ = size / 2 + south
    this.goalZoom = CameraRig.zoomFor(distance)
    if (instant) this.settle()
  }

  /** Lleva la vista a un punto dejándolo en medio del hueco que queda entre los paneles. */
  lookBetween(x: number, z: number, distance: number, aspect: number, left: number, right: number, instant = false): void {
    const half = Math.tan((camara.campoVision / 2) * RAD)
    this.goalX = x - (left - right) * half * aspect * distance
    this.goalZ = z
    this.goalZoom = CameraRig.zoomFor(distance)
    if (instant) this.settle()
  }

  /** Lleva la vista a un punto; `instant` salta sin deslizarse. */
  lookAt(x: number, z: number, distance?: number, instant = false): void {
    this.goalX = x
    this.goalZ = z
    if (distance !== undefined) this.goalZoom = CameraRig.zoomFor(distance)
    this.clampGoal()
    if (instant) this.settle()
  }

  private settle(): void {
    this.x = this.goalX
    this.z = this.goalZ
    this.zoom = this.goalZoom
    this.groundY = this.groundBelow()
  }

  update(dt: number): void {
    // Mismo resultado a 60 que a 240 imágenes por segundo.
    const k = 1 - Math.exp(-camara.suavidad * dt)
    this.x += (this.goalX - this.x) * k
    this.z += (this.goalZ - this.z) * k
    this.zoom += (this.goalZoom - this.zoom) * k
    this.groundY += (this.groundBelow() - this.groundY) * (1 - Math.exp(-5 * dt))
  }

  /** Media del suelo alrededor del punto de mira: la vista no da saltos con cada bache. */
  private groundBelow(): number {
    let sum = 0
    for (const [dx, dz] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]] as const) sum += Math.max(0, this.terrain.heightAt(this.x + dx, this.z + dz))
    return sum / 5
  }

  private clampGoal(): void {
    const edge = camara.margenMapa
    this.goalX = clamp(this.goalX, edge, this.terrain.size - edge)
    this.goalZ = clamp(this.goalZ, edge, this.terrain.size - edge)
  }

  pose(): CameraPose {
    const { distance, pitch, terrain } = this
    const z = this.z + Math.cos(pitch) * distance
    // Nunca por debajo de una montaña que quede detrás de la cámara.
    const y = Math.max(this.groundY + Math.sin(pitch) * distance, terrain.heightAt(this.x, z) + 3)
    const half = Math.tan((camara.campoVision / 2) * RAD)
    // Distancia a la que el borde superior e inferior de la pantalla tocan el suelo.
    const top = Math.sin(pitch) - half * Math.cos(pitch)
    const bottom = Math.sin(pitch) + half * Math.cos(pitch)
    return {
      position: { x: this.x, y, z },
      target: { x: this.x, y: this.groundY, z: this.z },
      near: Math.max(1, ((y - terrain.maxHeight - 3) / bottom) * 0.95),
      far: ((y + 4) / top) * 1.06,
    }
  }
}
