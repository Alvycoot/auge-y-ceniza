import type { CameraPose, Terrain } from './camera-rig.ts'

/** Un punto del vuelo: dónde está la cámara, a qué altura sobre el suelo, y a qué punto del suelo mira. */
export interface Waypoint {
  x: number
  z: number
  height: number
  lookX: number
  lookZ: number
}

/** Curva suave que pasa por los cuatro puntos y va del segundo al tercero (Catmull-Rom). */
const curve = (a: number, b: number, c: number, d: number, t: number): number => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)

/** Vuelo sin fin de la cámara por una vuelta de puntos, para el fondo del menú. */
export class Flight {
  /** Por qué punto va: 1.5 es a medio camino entre el segundo y el tercero. */
  at: number
  private readonly path: readonly Waypoint[]
  private readonly terrain: Terrain
  /** Casillas por segundo. */
  private readonly speed: number

  constructor(path: readonly Waypoint[], terrain: Terrain, speed: number, start = 0) {
    this.path = path
    this.terrain = terrain
    this.speed = speed
    this.at = start
  }

  update(dt: number): void {
    // Los tramos largos duran más, para ir siempre igual de rápido.
    const { path } = this
    const from = path[Math.floor(this.at)]!
    const to = path[(Math.floor(this.at) + 1) % path.length]!
    const length = Math.hypot(to.x - from.x, to.z - from.z, to.lookX - from.lookX, to.lookZ - from.lookZ)
    this.at = (this.at + (this.speed * dt) / Math.max(1, length)) % path.length
  }

  pose(): CameraPose {
    const { path, terrain } = this
    const k = Math.floor(this.at)
    const t = this.at - k
    const [a, b, c, d] = [-1, 0, 1, 2].map((step) => path[(k + step + path.length) % path.length]!) as [Waypoint, Waypoint, Waypoint, Waypoint]
    const mix = (read: (point: Waypoint) => number) => curve(read(a), read(b), read(c), read(d), t)
    const ground = (x: number, z: number) => Math.max(0, terrain.heightAt(x, z))
    const [x, z, lookX, lookZ] = [mix((p) => p.x), mix((p) => p.z), mix((p) => p.lookX), mix((p) => p.lookZ)]
    return {
      position: { x, y: mix((p) => ground(p.x, p.z) + p.height), z },
      target: { x: lookX, y: mix((p) => ground(p.lookX, p.lookZ)) + 1, z: lookZ },
      near: 1,
      far: terrain.size * 1.5,
    }
  }
}
