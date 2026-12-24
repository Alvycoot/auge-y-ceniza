/**
 * Dibuja los retratos de los personajes de la campaña con las mismas piezas que las tropas.
 *
 *   node tools/build-portraits.ts <carpeta de trabajo> [carpeta de salida]
 *
 * La carpeta es la de `build-units.ts`, con los originales de KayKit.
 */
import { join } from 'node:path'
import { isMainThread, Worker, workerData } from 'node:worker_threads'
import sharp from 'sharp'
import { Color, Matrix4, Vector3 } from 'three/webgpu'
import { CHARACTERS, type Speaker } from '../src/sim/missions/mission.ts'
import { busts, type Bust } from './units/busts.ts'
import { human, loadCharacter, type Character } from './units/kaykit.ts'
import { place } from './units/mesh.ts'
import { KIND } from './units/paint.ts'

const [work, out = 'src/ui/retratos'] = process.argv.slice(2)
if (!work) throw new Error('Falta la carpeta de trabajo')

/** Lado del retrato y cuántas veces más grande se dibuja, para que los bordes salgan suaves. */
const SIDE = 256
const FINE = 3
/** Luces repartidas por toda la esfera, y lado de la sombra que da cada una. */
const LIGHTS = 220
const SHADOW = 420
const EXPOSURE = 0.62

type Point = readonly [x: number, y: number, depth: number]

/** Apunta en cada píxel a qué distancia está el triángulo que queda delante y, si se pide, cuál es. Entonces no cuentan los que dan la espalda. */
function raster(points: readonly Point[], side: number, depth: Float32Array, owner?: Int32Array): void {
  depth.fill(Infinity)
  owner?.fill(-1)
  for (let t = 0; t < points.length; t += 3) {
    const [a, b, c] = [points[t]!, points[t + 1]!, points[t + 2]!]
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if (Math.abs(area) < 1e-6 || (owner && area > 0)) continue
    for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(side - 1, Math.max(a[1], b[1], c[1])); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(side - 1, Math.max(a[0], b[0], c[0])); x++) {
        const u = ((b[0] - x - 0.5) * (c[1] - y - 0.5) - (b[1] - y - 0.5) * (c[0] - x - 0.5)) / area
        const v = ((c[0] - x - 0.5) * (a[1] - y - 0.5) - (c[1] - y - 0.5) * (a[0] - x - 0.5)) / area
        if (u < 0 || v < 0 || u + v > 1) continue
        const z = u * a[2] + v * b[2] + (1 - u - v) * c[2]
        const i = y * side + x
        if (z >= depth[i]!) continue
        depth[i] = z
        if (owner) owner[i] = t
      }
    }
  }
}

const KEY = new Vector3(-0.62, 0.52, 0.72).normalize()
const RIM = new Vector3(0.78, 0.3, -0.62).normalize()
/** La luz que llega de cada lado: un cielo gris, un foco cálido por delante y brasa por detrás. */
function radiance(d: Vector3): Color {
  const sky = new Color(0.34, 0.38, 0.45).multiplyScalar(0.5 + 0.5 * d.y)
  const ground = new Color(0.2, 0.15, 0.11).multiplyScalar(0.5 - 0.5 * d.y)
  const near = (to: Vector3, wide: number) => Math.max(0, (d.dot(to) - wide) / (1 - wide)) ** 1.5
  return sky.add(ground).add(new Color(5.2, 4.5, 3.5).multiplyScalar(near(KEY, 0.8))).add(new Color(6.5, 2.7, 0.9).multiplyScalar(near(RIM, 0.75)))
}

function draw({ soup: dull, glow = [], primary, secondary, backdrop, turn }: Bust, pose: readonly Matrix4[], face: Vector3): Buffer {
  const soup = [...dull, ...glow]
  const side = SIDE * FINE
  const spin = new Matrix4().makeRotationY(turn)
  const spots = soup.map((vertex) => place(vertex, pose).sub(face).applyMatrix4(spin))
  const tints: Record<number, Color> = { [KIND.own]: new Color(1, 1, 1), [KIND.primary]: new Color(primary), [KIND.secondary]: new Color(secondary), [KIND.coat]: new Color(1, 1, 1), [KIND.metal]: new Color(1, 1, 1) }

  // La cámara mira a la cara desde un poco más arriba.
  const [far, zoom] = [5.2, 6.6]
  const seen = spots.map(({ x, y, z }): Point => {
    const depth = far - z
    return [side / 2 + ((x * zoom) / depth) * side * 0.5, side / 2 - (((y - 0.02 * z) * zoom) / depth) * side * 0.5, depth]
  })
  const depth = new Float32Array(side * side)
  const owner = new Int32Array(side * side)
  raster(seen, side, depth, owner)

  const normals = spots.map((_, i) => {
    const t = i - (i % 3)
    return spots[t + 1]!.clone().sub(spots[t]!).cross(spots[t + 2]!.clone().sub(spots[t]!)).normalize()
  })
  const lit = new Float32Array(side * side * 3)
  const shade = new Float32Array(SHADOW * SHADOW)
  const reach = 1.7
  for (let k = 0; k < LIGHTS; k++) {
    const y = 1 - (2 * (k + 0.5)) / LIGHTS
    const around = k * Math.PI * (3 - Math.sqrt(5))
    const wide = Math.sqrt(1 - y * y)
    const to = new Vector3(Math.cos(around) * wide, y, Math.sin(around) * wide)
    const glow = radiance(to).multiplyScalar(4 / LIGHTS)
    const right = new Vector3(Math.abs(to.y) > 0.99 ? 1 : 0, Math.abs(to.y) > 0.99 ? 0 : 1, 0).cross(to).normalize()
    const up = new Vector3().crossVectors(to, right)
    const flat = (p: Vector3): Point => [(p.dot(right) / reach + 1) * SHADOW * 0.5, (p.dot(up) / reach + 1) * SHADOW * 0.5, -p.dot(to)]
    raster(spots.map(flat), SHADOW, shade)
    const p = new Vector3()
    for (let i = 0; i < owner.length; i++) {
      const t = owner[i]!
      if (t < 0) continue
      const n = normals[t]!
      const facing = n.dot(to)
      const metal = soup[t]!.kind === KIND.metal
      if (facing <= 0) continue
      const z = depth[i]!
      p.set((((i % side) + 0.5) / side * 2 - 1) * z / zoom, 0, far - z)
      p.y = (1 - ((Math.floor(i / side) + 0.5) / side) * 2) * z / zoom + 0.02 * p.z
      const [u, v, d] = flat(p.addScaledVector(n, 0.02))
      const at = Math.floor(v) * SHADOW + Math.floor(u)
      if (d > shade[at]! + 0.012) continue
      // En el metal, además, el brillo de las luces que rebotan hacia la cámara.
      const half = metal ? Math.max(0, 2 * facing * n.z - to.z) ** 12 * 5 : 0
      lit[i * 3]! += glow.r * (facing + half)
      lit[i * 3 + 1]! += glow.g * (facing + half)
      lit[i * 3 + 2]! += glow.b * (facing + half)
    }
  }

  const data = Buffer.alloc(side * side * 3)
  const [top, bottom] = backdrop.map((hex) => new Color(hex))
  const film = (x: number) => (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)
  const color = new Color()
  for (let i = 0; i < owner.length; i++) {
    const t = owner[i]!
    if (t < 0) {
      const [x, y] = [(i % side) / side - 0.5, i / side / side]
      color.copy(top!).lerp(bottom!, Math.min(1, Math.max(0, y * 0.9 + x * x * 1.6)))
    } else {
      const { kind, color: own } = soup[t]!
      const tint = tints[kind]!
      const light = (c: number) => (t < dull.length ? lit[i * 3 + c]! * EXPOSURE : 1.6)
      color.setRGB(film(own[0] * tint.r * light(0)), film(own[1] * tint.g * light(1)), film(own[2] * tint.b * light(2)))
    }
    color.convertLinearToSRGB()
    data[i * 3] = Math.min(255, Math.max(0, color.r * 255))
    data[i * 3 + 1] = Math.min(255, Math.max(0, color.g * 255))
    data[i * 3 + 2] = Math.min(255, Math.max(0, color.b * 255))
  }
  return data
}

// Cada retrato, en su hilo.
if (isMainThread) for (const name of Object.keys(CHARACTERS)) new Worker(new URL(import.meta.url), { workerData: name, argv: process.argv.slice(2) })
else {
  const [knight, rogue, hooded, barbarian] = (await Promise.all(['Knight', 'Rogue', 'Rogue_Hooded', 'Barbarian'].map((name) => loadCharacter(join(work, `${name}.glb`))))) as [Character, Character, Character, Character]
  const pose = knight.pose('Idle', 0.2)
  const face = knight.joints[human('head')]!.clone().applyMatrix4(pose[human('head')]!).add(new Vector3(0, 0.32, 0))
  const name = workerData as Speaker
  const raw = draw(busts({ knight, rogue, hooded, barbarian })[name], pose, face)
  await sharp(raw, { raw: { width: SIDE * FINE, height: SIDE * FINE, channels: 3 } }).resize(SIDE, SIDE, { kernel: 'lanczos3' }).webp({ quality: 88 }).toFile(join(out, `${name}.webp`))
}
