import { Group, MeshStandardNodeMaterial, Vector3, type BufferAttribute } from 'three/webgpu'
import { attribute, cross, Fn, normalize, positionGeometry, vec3, vec4 } from 'three/tsl'
import type { Shot } from '../sim/combat/combat.ts'
import { BUILDINGS, type BuildingType } from '../sim/economy/rules.ts'
import { createRng } from '../sim/random.ts'
import { UNIT_TYPES } from '../sim/units.ts'
import { Copies } from './copies.ts'
import { Shape, solid } from './shape.ts'
import { DARK_STONE, STRAW, WOOD } from './tones.ts'

const MOST = 1200
/** Desde qué altura dispara cada unidad y cuánto por delante de sí. */
const MUZZLE: Partial<Record<string, readonly [high: number, ahead: number]>> = { arquero: [0.74, 0.42], carro: [1.02, 0.1], catapulta: [1.2, 0.05] }
/** A qué altura le da a alguien de pie, y a un edificio, en partes de su altura. */
const CHEST = 0.5
const WALL = 0.4

/** Algo que se está viendo volar. Dura un paso más que en la partida, que lo quita justo al llegar. */
interface Flight {
  shot: Shot
  fromY: number
  toY: number
  /** Lo que se aparta su salida del centro de quien lo lanza. */
  sideX: number
  sideZ: number
}

interface Air {
  shots: readonly Shot[]
  /** El momento que se está dibujando, en pasos de simulación. */
  now: number
  sees(x: number, z: number): boolean
  heightAt(x: number, z: number): number
  /** Avisa cuando dispara un edificio: de las tropas ya se sabe por su movimiento. */
  onLaunch(x: number, z: number): void
  /** Avisa al llegar, para levantar polvo. */
  onLand(x: number, y: number, z: number, stone: boolean): void
}

/** Dibuja las flechas y las piedras que van por el aire. */
export class ShotView {
  readonly group = new Group()
  private readonly arrows: Copies
  private readonly stones: Copies
  private readonly flying = new Map<number, Flight>()

  constructor() {
    this.group.name = 'Proyectiles'
    this.group.matrixAutoUpdate = false
    const material = createShotMaterial()
    const make = (name: string, shape: Shape) => {
      const geometry = shape.build()
      const copies = new Copies(name, { index: null, attributes: { position: geometry.getAttribute('position') as BufferAttribute, color: geometry.getAttribute('color') as BufferAttribute } }, material, ['place', 'way'], MOST)
      copies.mesh.castShadow = true
      this.group.add(copies.mesh)
      return copies
    }
    this.arrows = make('flechas', arrow())
    this.stones = make('piedras', stone())
  }

  update({ shots, now, sees, heightAt, onLaunch, onLand }: Air): void {
    for (const shot of shots) {
      if (this.flying.has(shot.id)) continue
      this.flying.set(shot.id, launch(shot, heightAt))
      if (shot.by < 0 && sees(shot.fromX, shot.fromY)) onLaunch(shot.fromX, shot.fromY)
    }
    this.arrows.begin()
    this.stones.begin()
    for (const [id, { shot, fromY, toY, sideX, sideZ }] of this.flying) {
      const t = (now - shot.start) / (shot.end - shot.start)
      const rock = shot.weapon.tipo === 'piedra'
      if (t >= 1) {
        this.flying.delete(id)
        if (sees(shot.toX, shot.toY)) onLand(shot.toX, toY, shot.toY, rock)
        continue
      }
      if (t < 0) continue
      const dx = shot.toX - shot.fromX - sideX
      const dz = shot.toY - shot.fromY - sideZ
      const x = shot.fromX + sideX + dx * t
      const z = shot.fromY + sideZ + dz * t
      if (!sees(x, z)) continue
      const far = Math.sqrt(dx * dx + dz * dz)
      const arc = rock ? 0.5 + far * 0.3 : far * 0.07
      const y = fromY + (toY - fromY) * t + 4 * arc * t * (1 - t)
      const climb = toY - fromY + 4 * arc * (1 - 2 * t)
      if (rock) this.stones.add(x, y, z, 1, Math.sin(now * 0.5 + id), Math.cos(now * 0.37 + id), Math.sin(now * 0.29), 0)
      else this.arrows.add(x, y, z, 1, dx, climb, dz, 0)
    }
    this.arrows.end()
    this.stones.end()
  }

  /** Al cambiar de partida. */
  clear(): void {
    this.flying.clear()
  }

  dispose(): void {
    ;(this.arrows.mesh.material as MeshStandardNodeMaterial).dispose()
    this.arrows.dispose()
    this.stones.dispose()
    this.group.clear()
  }
}

/** Calcula de dónde sale y a qué altura llega. */
function launch(shot: Shot, heightAt: Air['heightAt']): Flight {
  const { source, target, fromX, fromY, toX, toY } = shot
  const isUnit = (name: string) => (UNIT_TYPES as string[]).includes(name)
  const end = heightAt(toX, toY) + (shot.weapon.tipo === 'piedra' ? 0.15 : isUnit(target) ? CHEST : BUILDINGS[target as BuildingType].alto * WALL)
  if (isUnit(source)) {
    const [high, ahead] = MUZZLE[source] ?? [CHEST, 0]
    const far = Math.max(0.01, Math.sqrt((toX - fromX) * (toX - fromX) + (toY - fromY) * (toY - fromY)))
    return { shot, fromY: heightAt(fromX, fromY) + high, toY: end, sideX: ((toX - fromX) / far) * ahead, sideZ: ((toY - fromY) / far) * ahead }
  }
  // Desde un edificio, cada flecha sale de una ventana.
  const { alto, lado } = BUILDINGS[source as BuildingType]
  const rng = createRng(`flecha-${shot.id}`)
  return { shot, fromY: heightAt(fromX, fromY) + alto * 0.78, toY: end, sideX: rng.range(-0.22, 0.22) * lado, sideZ: rng.range(-0.22, 0.22) * lado }
}

/** Una flecha algo más grande de lo que le toca: si no, desde arriba no se ve. */
function arrow(): Shape {
  const s = new Shape()
  const at = (z: number) => new Vector3(0, 0, z)
  s.tube(at(-0.34), at(0.3), 0.018, 0.018, 4, WOOD, () => 1.4, false)
  s.tube(at(0.28), at(0.42), 0.042, 0, 4, solid('#c8d0d8'))
  for (const turn of [0, Math.PI / 2]) {
    const out = new Vector3(Math.cos(turn), Math.sin(turn), 0).multiplyScalar(0.06)
    const [a, b, c, d] = [at(-0.38).add(out), at(-0.18).add(out.clone().multiplyScalar(0.4)), at(-0.18).sub(out.clone().multiplyScalar(0.4)), at(-0.38).sub(out)]
    s.quad(a, b, c, d, solid('#f4efe0'))
    s.quad(d, c, b, a, solid('#f4efe0'))
  }
  return s
}

function stone(): Shape {
  const s = new Shape()
  s.blob(new Vector3(), new Vector3(0.15, 0.13, 0.14), 1, 0.13, createRng('piedra'), DARK_STONE)
  // Vetas claras, para que se note que gira.
  s.blob(new Vector3(0.05, 0.05, 0), new Vector3(0.12, 0.1, 0.12), 0, 0.1, createRng('veta'), STRAW, () => 0.7)
  return s
}

/** `place`: x, altura, z y tamaño. `way`: hacia dónde apunta. */
function createShotMaterial(): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ roughness: 0.8 })
  material.name = 'Proyectiles'
  const place = () => attribute<'vec4'>('place', 'vec4')
  material.positionNode = Fn(() => {
    const ahead = normalize(attribute<'vec4'>('way', 'vec4').xyz.add(vec3(0.0001, 0, 0))).toVar()
    const side = normalize(cross(vec3(0, 1, 0), ahead)).toVar()
    const up = cross(ahead, side)
    const p = positionGeometry.mul(place().w)
    return side.mul(p.x).add(up.mul(p.y)).add(ahead.mul(p.z)).add(place().xyz)
  })()
  material.colorNode = vec4(attribute<'vec4'>('color', 'vec4').xyz.mul(2), 1)
  return material
}
