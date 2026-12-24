import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { NodeIO, type Document } from '@gltf-transform/core'
import { Matrix4, Vector3, type BufferGeometry } from 'three/webgpu'
import { calm, openAtlas, type Rgb } from '../atlas.ts'

const SOURCE = 'https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0/main/addons/kaykit_medieval_hexagon_pack/Assets/gltf'

export interface Vertex {
  p: Vector3
  color: Rgb
  /** La máscara de su pintura (`Paint.mask`): si el color lo pone el bando, aquí solo se guarda la claridad. */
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

/** Los adornos de KayKit, que se descargan la primera vez que hacen falta. */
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

  /** Un objeto de adorno: cajas, sacos, barriles. */
  async prop(name: string): Promise<Soup> {
    return this.gather(await this.read(`decoration/props/${name}`))
  }

  private gather(doc: Document): Soup {
    const soup: Soup = []
    for (const node of doc.getRoot().listNodes()) {
      const place = new Matrix4().fromArray(node.getWorldMatrix())
      for (const part of node.getMesh()?.listPrimitives() ?? []) {
        const position = part.getAttribute('POSITION')!
        const uv = part.getAttribute('TEXCOORD_0')!
        for (const i of part.getIndices()!.getArray()!) {
          const color = warm(calm(this.texel(...(uv.getElement(i, [0, 0]) as [number, number]))))
          soup.push({ p: new Vector3(...(position.getElement(i, [0, 0, 0]) as [number, number, number])).applyMatrix4(place), color, team: 0 })
        }
      }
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
