import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { NodeIO, type Document } from '@gltf-transform/core'
import { Matrix4, Vector3, type BufferGeometry } from 'three/webgpu'
import { calm, greyOf, openAtlas, type Rgb } from '../atlas.ts'

const SOURCE = 'https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0/main/addons/kaykit_medieval_hexagon_pack/Assets/gltf'
/** Lo que cambia un tono entre la versión azul y la roja para contar como color de bando. */
const TEAM = 0.04

export interface Vertex {
  p: Vector3
  color: Rgb
  /** 1 si el color lo pone el bando: entonces solo se guarda la claridad. */
  team: number
}
/** Triángulos sueltos, de tres en tres vértices. */
export type Soup = Vertex[]

export interface Spot {
  x?: number
  y?: number
  z?: number
  scale?: number
  /** Giro en radianes. */
  turn?: number
  /** Estira solo la altura. */
  tall?: number
}

/** Coloca una pieza. */
export function put(soup: Soup, { x = 0, y = 0, z = 0, scale = 1, turn = 0, tall = 1 }: Spot): Soup {
  const m = new Matrix4().makeTranslation(x, y, z).multiply(new Matrix4().makeRotationY(turn)).multiply(new Matrix4().makeScale(scale, scale * tall, scale))
  return soup.map(({ p, color, team }) => ({ p: p.clone().applyMatrix4(m), color, team }))
}

/** Pasa a triángulos sueltos una pieza hecha por código. */
export function soupOf(geometry: BufferGeometry): Soup {
  const p = geometry.getAttribute('position')
  const c = geometry.getAttribute('color')
  return Array.from({ length: p.count }, (_, i) => ({ p: new Vector3().fromBufferAttribute(p, i), color: [c.getX(i) * 2, c.getY(i) * 2, c.getZ(i) * 2] as Rgb, team: c.getW(i) }))
}

/** La piedra del paquete tira a azul; aquí, a la de las ruinas del mapa. */
function warm([r, g, b]: Rgb): Rgb {
  const stone = b > r * 1.04 && b < r * 1.6 && Math.abs(g - b) < 0.12
  return stone ? [r * 1.13, g * 1.02, b * 0.86] : [r, g, b]
}

/** Las piezas de KayKit, que se descargan la primera vez que hacen falta. */
export class Kit {
  private readonly io = new NodeIO()
  private readonly dir: string
  private readonly texel: (u: number, v: number) => Rgb

  private constructor(dir: string, texel: (u: number, v: number) => Rgb) {
    this.dir = dir
    this.texel = texel
  }

  static async open(dir: string): Promise<Kit> {
    await fetchOnce(`${SOURCE}/buildings/blue/hexagons_medieval.png`, join(dir, 'hexagons_medieval.png'))
    return new Kit(dir, await openAtlas(join(dir, 'hexagons_medieval.png')))
  }

  private async read(path: string): Promise<Document> {
    const file = join(this.dir, `${path}.gltf`)
    await Promise.all(['gltf', 'bin'].map((ext) => fetchOnce(`${SOURCE}/${path}.${ext}`, join(this.dir, `${path}.${ext}`))))
    // La imagen se lee aparte: solo se copia para que el archivo se pueda abrir.
    await fetchOnce(`${SOURCE}/buildings/blue/hexagons_medieval.png`, join(dirname(file), 'hexagons_medieval.png'))
    return this.io.read(file)
  }

  /** Un objeto de adorno, sin color de bando. */
  async prop(name: string): Promise<Soup> {
    return this.gather(await this.read(`decoration/props/${name}`))
  }

  /** Un edificio. Con `only` se queda con las partes que lleven ese texto en el nombre; con `without`, con las demás. */
  async building(name: string, { only, without }: { only?: string; without?: string } = {}): Promise<Soup> {
    const [blue, red] = await Promise.all(['blue', 'red'].map((color) => this.read(`buildings/${color}/building_${name}_${color}`)))
    const keep = (part: string) => (!only || part.includes(only)) && (!without || !part.includes(without))
    return this.gather(blue!, red, keep)
  }

  /** Dónde cuelga una parte dentro de su edificio. */
  async hub(name: string, part: string): Promise<Vector3> {
    const doc = await this.read(`buildings/blue/building_${name}_blue`)
    return new Vector3(...doc.getRoot().listNodes().find((node) => node.getName().includes(part))!.getWorldTranslation())
  }

  private gather(doc: Document, other?: Document, keep: (part: string) => boolean = () => true): Soup {
    const solids = (d: Document) => d.getRoot().listNodes().filter((node) => node.getMesh())
    const twins = other ? solids(other) : []
    const soup: Soup = []
    solids(doc).forEach((node, n) => {
      if (!keep(node.getName())) return
      const place = new Matrix4().fromArray(node.getWorldMatrix())
      node.getMesh()!.listPrimitives().forEach((part, k) => {
        const position = part.getAttribute('POSITION')!
        const colors = [part, twins[n]?.getMesh()!.listPrimitives()[k]].map((p) => p?.getAttribute('TEXCOORD_0'))
        const read = (which: number, i: number) => this.texel(...(colors[which]!.getElement(i, [0, 0]) as [number, number]))
        const index = part.getIndices()!.getArray()!
        for (let t = 0; t < index.length; t += 3) {
          const face = [index[t]!, index[t + 1]!, index[t + 2]!]
          const team = colors[1] !== undefined && face.every((i) => read(0, i).some((c, q) => Math.abs(c - read(1, i)[q]!) > TEAM))
          for (const i of face) {
            const rgb = read(0, i)
            soup.push({ p: new Vector3(...(position.getElement(i, [0, 0, 0]) as [number, number, number])).applyMatrix4(place), color: team ? rgb : warm(calm(rgb)), team: team ? 1 : 0 })
          }
        }
      })
    })
    // Donde el color lo pone el bando se guarda solo la claridad, comparada con la media.
    const cloth = soup.filter(({ team }) => team)
    const mean = cloth.reduce((sum, { color }) => sum + greyOf(color), 0) / Math.max(1, cloth.length)
    for (const vertex of cloth) {
      const shade = Math.min(1.6, Math.max(0.45, greyOf(vertex.color) / mean))
      vertex.color = [shade, shade, shade]
    }
    return soup
  }
}

async function fetchOnce(url: string, path: string): Promise<void> {
  if (existsSync(path)) return
  await mkdir(dirname(path), { recursive: true })
  const res = await fetch(url, { headers: { 'User-Agent': 'texture-downloader/1.0' } })
  if (!res.ok) throw new Error(`${res.status} al descargar ${url}`)
  await writeFile(path, Buffer.from(await res.arrayBuffer()))
}
