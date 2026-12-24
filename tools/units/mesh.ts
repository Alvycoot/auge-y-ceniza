import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import { Matrix4, Vector3 } from 'three/webgpu'
import type { UnitModel } from '../../src/render/units/unit-file.ts'
import type { Weights } from './horse.ts'

export interface Vertex {
  /** En la postura de reposo. */
  p: Vector3
  w: Weights
  color: [number, number, number]
  /** Quién pone el color, según `KIND`. */
  kind: number
}

/** Coloca un vértice en una postura. */
export function place({ p, w }: Vertex, pose: readonly Matrix4[], out = new Vector3()): Vector3 {
  out.set(0, 0, 0)
  const moved = new Vector3()
  for (const [bone, weight] of w) out.addScaledVector(moved.copy(p).applyMatrix4(pose[bone]!), weight)
  return out
}

const PIXELS = 420
/** Lo que se aparta una cara vista por detrás: en las telas de dos caras tiene que ganar la de delante. */
const BEHIND = 0.004

/**
 * Quita los triángulos que no se ven desde ningún sitio en ninguna postura: cabezas
 * dentro de cascos, brazos dentro de mangas, suelas. Se dibuja el modelo desde muchos
 * puntos y se apunta qué triángulo queda delante en cada píxel.
 */
export function dropHidden(soup: Vertex[], poses: readonly (readonly Matrix4[])[]): Vertex[] {
  const count = soup.length / 3
  const seen = new Uint8Array(count)
  const views: Vector3[] = []
  for (const [height, turns] of [[-0.12, 10], [0.35, 10], [0.75, 8], [1.5, 1]] as const) for (let k = 0; k < turns; k++) views.push(new Vector3(Math.cos((k / turns) * Math.PI * 2) * Math.cos(height), Math.sin(height), Math.sin((k / turns) * Math.PI * 2) * Math.cos(height)))
  const depth = new Float32Array(PIXELS * PIXELS)
  const owner = new Int32Array(PIXELS * PIXELS)
  for (const pose of poses) {
    const points = soup.map((vertex) => place(vertex, pose))
    const low = points.reduce((a, p) => a.min(p), new Vector3(9, 9, 9))
    const high = points.reduce((a, p) => a.max(p), new Vector3(-9, -9, -9))
    const center = low.clone().add(high).multiplyScalar(0.5)
    const scale = PIXELS / low.distanceTo(high)
    for (const toEye of views) {
      const side = new Vector3(toEye.y > 0.99 ? 1 : 0, toEye.y > 0.99 ? 0 : 1, 0).cross(toEye).normalize()
      const up = new Vector3().crossVectors(toEye, side)
      depth.fill(-Infinity)
      owner.fill(-1)
      const flat = points.map((p) => {
        const d = p.clone().sub(center)
        return [d.dot(side) * scale + PIXELS / 2, d.dot(up) * scale + PIXELS / 2, d.dot(toEye)] as const
      })
      for (let t = 0; t < count; t++) {
        const [a, b, c] = [flat[t * 3]!, flat[t * 3 + 1]!, flat[t * 3 + 2]!]
        const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
        // De espaldas no se dibuja, pero sí tapa.
        const facing = area > 1e-6
        if (Math.abs(area) < 1e-6) continue
        for (let y = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))); y <= Math.min(PIXELS - 1, Math.max(a[1], b[1], c[1])); y++) {
          for (let x = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))); x <= Math.min(PIXELS - 1, Math.max(a[0], b[0], c[0])); x++) {
            const u = ((b[0] - x - 0.5) * (c[1] - y - 0.5) - (b[1] - y - 0.5) * (c[0] - x - 0.5)) / area
            const v = ((c[0] - x - 0.5) * (a[1] - y - 0.5) - (c[1] - y - 0.5) * (a[0] - x - 0.5)) / area
            if (u < 0 || v < 0 || u + v > 1) continue
            const z = u * a[2] + v * b[2] + (1 - u - v) * c[2] - (facing ? 0 : BEHIND)
            const i = y * PIXELS + x
            if (z <= depth[i]!) continue
            depth[i] = z
            owner[i] = facing ? t : -1
          }
        }
      }
      for (const t of owner) if (t >= 0) seen[t] = 1
    }
  }
  // Los vecinos por un borde también se quedan: son caras tan finas que pueden no tocar ningún píxel.
  const key = (p: Vector3) => `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`
  const edges = new Set<string>()
  const eachEdge = (t: number, use: (edge: string) => void) => {
    const keys = [0, 1, 2].map((k) => key(soup[t * 3 + k]!.p))
    for (let k = 0; k < 3; k++) use([keys[k]!, keys[(k + 1) % 3]!].sort().join('|'))
  }
  for (let t = 0; t < count; t++) if (seen[t]) eachEdge(t, (edge) => edges.add(edge))
  return soup.filter((_, i) => {
    const t = Math.floor(i / 3)
    if (seen[t]) return true
    let near = false
    eachEdge(t, (edge) => (near ||= edges.has(edge)))
    return near
  })
}

/** Un trozo del modelo que se simplifica aparte, con los triángulos que debe tener en cada nivel de detalle. */
export interface Group {
  /** Pieza de quita y pon, según `PARTS`; 0 si se ve siempre. */
  part: number
  soup: Vertex[]
  targets: readonly number[]
}

/** Junta vértices iguales y prepara varios niveles de detalle que comparten la misma lista. */
export async function buildModel(rig: string, clips: string[], groups: readonly Group[]): Promise<UnitModel> {
  await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready])
  const slots = new Map<string, number>()
  const vertices: (Vertex & { part: number })[] = []
  /** Triángulos de una pieza, ya con números de vértice y sin los que se han quedado en nada. */
  const join = ({ part, soup }: Group) => {
    const all = soup.map((vertex) => {
      const { p, w, color, kind } = vertex
      const key = `${part}:` + [p.x, p.y, p.z].map((n) => n.toFixed(3)).join() + color.map((c) => c.toFixed(2)).join() + kind + w.map(([b, k]) => `${b}:${k.toFixed(1)}`).join()
      let slot = slots.get(key)
      if (slot === undefined) {
        slot = vertices.length
        slots.set(key, slot)
        vertices.push({ ...vertex, part })
      }
      return slot
    })
    const kept: number[] = []
    for (let t = 0; t < all.length; t += 3) {
      const [a, b, c] = [all[t]!, all[t + 1]!, all[t + 2]!]
      if (a !== b && b !== c && a !== c) kept.push(a, b, c)
    }
    return Uint32Array.from(kept)
  }
  const joined = groups.map(join)

  const positions = Float32Array.from(vertices.flatMap(({ p }) => p.toArray()))
  const traits = Float32Array.from(vertices.flatMap(({ color, kind }) => [...color, kind]))
  const count = groups[0]!.targets.length
  const levels = Array.from({ length: count }, (): number[] => [])
  groups.forEach(({ targets }, g) => {
    let from: Uint32Array = joined[g]!
    targets.forEach((triangles, n) => {
      if (from.length > triangles * 3) {
        ;[from] = MeshoptSimplifier.simplifyWithAttributes(from, positions, 3, traits, 4, [0.35, 0.35, 0.35, 0.5], null, triangles * 3, 1, n > 0 ? ['Permissive', 'Prune'] : ['Prune'])
      }
      for (const i of from) levels[n]!.push(i)
    })
  })

  // Se ordenan para que la GPU repita el menor trabajo posible y se tiran los vértices que ya no usa nadie.
  const order = Uint32Array.from(levels[0]!)
  const [remap, used] = MeshoptEncoder.reorderMesh(order, true, false)
  const numbered = [order, ...levels.slice(1).map((level) => level.map((i) => remap[i]!))]
  const sorted: (typeof vertices)[number][] = Array.from({ length: used })
  vertices.forEach((vertex, i) => {
    if (remap[i]! < used) sorted[remap[i]!] = vertex
  })

  const bones = new Uint8Array(used * 4)
  const weights = new Uint8Array(used * 4)
  sorted.forEach(({ w }, i) => {
    const top = w.toSorted((a, b) => b[1] - a[1]).slice(0, 4)
    const sum = top.reduce((s, [, k]) => s + k, 0)
    let left = 255
    top.forEach(([bone, k], n) => {
      bones[i * 4 + n] = bone
      weights[i * 4 + n] = n === top.length - 1 ? left : Math.round((k / sum) * 255)
      left -= weights[i * 4 + n]!
    })
  })
  let start = 0
  return {
    rig,
    clips,
    position: Float32Array.from(sorted.flatMap(({ p }) => p.toArray())),
    paint: Uint16Array.from(sorted.flatMap(({ color, kind }) => [...color.map((c) => Math.round(Math.min(1, Math.max(0, c / 2)) * 65535)), Math.round((kind / 8) * 65535)])),
    bones,
    weights,
    part: Uint8Array.from(sorted, ({ part }) => part),
    index: Uint16Array.from(numbered.flatMap((level) => [...level])),
    levels: numbered.map(({ length }) => {
      const level = { start, count: length }
      start += length
      return level
    }),
  }
}
