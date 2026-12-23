/**
 * Descarga los materiales CC0 y los convierte en los archivos que carga el juego.
 *
 *   node tools/build-assets.ts <carpeta de trabajo> [lado de textura]
 *
 * La carpeta de trabajo guarda los originales y puede estar fuera del proyecto.
 * Solo se publican los resultados, en public/assets.
 */
import { existsSync } from 'node:fs'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Document, NodeIO } from '@gltf-transform/core'
import sharp from 'sharp'
import materiales from '../src/data/materiales.json' with { type: 'json' }

const work = process.argv[2]
if (!work) throw new Error('Falta la carpeta de trabajo')
const side = Number(process.argv[3] ?? 1024)
const out = 'public/assets'
const headers = { 'User-Agent': 'texture-downloader/1.0' }

const KAYKIT = 'https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0/main/addons/kaykit_medieval_hexagon_pack/Assets/gltf/decoration'
const MODELS: Record<string, string[]> = {
  nature: ['tree_single_A', 'tree_single_B', 'rock_single_A', 'rock_single_B', 'rock_single_C', 'rock_single_D', 'rock_single_E', 'waterplant_B', 'waterplant_C', 'waterlily_A', 'waterlily_B'],
  props: ['tent', 'barrel', 'crate_A_big', 'crate_B_small', 'sack', 'weaponrack', 'resource_lumber'],
}

async function download(url: string, path: string) {
  if (existsSync(path)) return
  const res = await fetch(url, { headers })
  if (!res.ok) throw new Error(`${res.status} al descargar ${url}`)
  await writeFile(path, Buffer.from(await res.arrayBuffer()))
}

/** Relieve (rojo y verde), rugosidad (azul) y altura de cada superficie, una capa debajo de otra. */
async function buildTextures() {
  const dir = join(work!, 'polyhaven')
  await mkdir(dir, { recursive: true })
  const layers = materiales.capas as (keyof typeof materiales.texturas)[]
  const surface = Buffer.alloc(side * side * 3 * layers.length)
  const height = Buffer.alloc(side * side * layers.length)

  await Promise.all(
    layers.map(async (name, layer) => {
      const { id } = materiales.texturas[name]
      const files = (await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers })).json()) as Record<string, Record<string, { jpg: { url: string } }>>
      // Se voltea en vertical para que la fila 0 sea v = 0, como espera la GPU.
      const read = async (key: string, short: string) => {
        const path = join(dir, `${id}_${short}.jpg`)
        await download(files[key]!['1k']!.jpg.url, path)
        const image = sharp(path).resize(side, side, { kernel: 'lanczos3' }).flip().removeAlpha()
        return (short === 'nor' ? image : image.greyscale()).raw().toBuffer({ resolveWithObject: true })
      }
      const [normal, rough, disp] = await Promise.all([read('nor_gl', 'nor'), read('Rough', 'rough'), read('Displacement', 'disp')])
      // La altura se estira para que todas las capas usen el rango completo al mezclarse.
      const sorted = Uint8Array.from({ length: side * side }, (_, i) => disp.data[i * disp.info.channels]!).sort()
      const lo = sorted[Math.floor(sorted.length * 0.02)]!
      const hi = Math.max(lo + 1, sorted[Math.floor(sorted.length * 0.98)]!)
      for (let i = 0; i < side * side; i++) {
        const o = (layer * side * side + i) * 3
        surface[o] = normal.data[i * normal.info.channels]!
        surface[o + 1] = normal.data[i * normal.info.channels + 1]!
        surface[o + 2] = rough.data[i * rough.info.channels]!
        height[layer * side * side + i] = Math.max(0, Math.min(255, ((disp.data[i * disp.info.channels]! - lo) / (hi - lo)) * 255))
      }
    }),
  )
  const shape = (channels: 1 | 3) => ({ raw: { width: side, height: side * layers.length, channels } })
  await sharp(surface, shape(3)).webp({ nearLossless: true, quality: 40, effort: 5 }).toFile(join(out, 'superficies.webp'))
  await sharp(height, shape(1)).webp({ quality: 78, effort: 5 }).toFile(join(out, 'alturas.webp'))
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

/** Une los modelos en un solo archivo y pasa los colores de la imagen a los vértices. */
async function buildModels() {
  const dir = join(work!, 'kaykit')
  await mkdir(dir, { recursive: true })
  const wanted = Object.entries(MODELS).flatMap(([folder, names]) => names.map((name) => ({ folder, name })))
  await Promise.all([
    download(`${KAYKIT}/nature/hexagons_medieval.png`, join(dir, 'hexagons_medieval.png')),
    ...wanted.flatMap(({ folder, name }) => ['gltf', 'bin'].map((ext) => download(`${KAYKIT}/${folder}/${name}.${ext}`, join(dir, `${name}.${ext}`)))),
  ])
  const atlas = await sharp(join(dir, 'hexagons_medieval.png')).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width, height } = atlas.info
  const texel = (u: number, v: number) => {
    const x = Math.min(width - 1, Math.floor((u - Math.floor(u)) * width))
    const y = Math.min(height - 1, Math.floor((v - Math.floor(v)) * height))
    return [0, 1, 2].map((c) => toLinear(atlas.data[(y * width + x) * 3 + c]! / 255)) as [number, number, number]
  }

  const io = new NodeIO()
  const pack = new Document()
  const buffer = pack.createBuffer()
  const scene = pack.createScene()

  for (const { name } of wanted) {
    const doc = await io.read(join(dir, `${name}.gltf`))
    const position: number[] = []
    const normal: number[] = []
    const color: number[] = []
    const index: number[] = []
    for (const node of doc.getRoot().listNodes()) {
      const t = node.getWorldTranslation()
      for (const p of node.getMesh()?.listPrimitives() ?? []) {
        const base = position.length / 3
        const pos = p.getAttribute('POSITION')!
        const nor = p.getAttribute('NORMAL')!
        const uv = p.getAttribute('TEXCOORD_0')!
        for (let i = 0; i < pos.getCount(); i++) {
          const [x, y, z] = pos.getElement(i, [0, 0, 0]) as [number, number, number]
          position.push(x + t[0], y + t[1], z + t[2])
          normal.push(...nor.getElement(i, []))
          const [u, v] = uv.getElement(i, [0, 0]) as [number, number]
          const [r, g, b] = texel(u, v)
          // Hojas y rocas se guardan en gris: el juego les da el color de cada tipo de mapa.
          const leaf = g > r * 1.15 && g > b * 1.15
          const rock = name.startsWith('rock')
          if (leaf || rock) {
            const grey = (0.21 * r + 0.72 * g + 0.07 * b) / (leaf ? 0.2 : 0.26)
            color.push(grey, grey, grey, 1)
          } else {
            // Los tonos del paquete son muy vivos: se apagan un poco para casar con el terreno.
            const grey = 0.21 * r + 0.72 * g + 0.07 * b
            const calm = (c: number) => (grey + (c - grey) * 0.68) * 1.18
            color.push(calm(r), calm(g), calm(b), 0)
          }
        }
        for (const i of p.getIndices()!.getArray()!) index.push(base + i)
      }
    }
    // Se guarda a la mitad para que los grises por encima de 1 no se recorten.
    const packed = Uint16Array.from(color, (c, i) => Math.round(Math.min(1, i % 4 === 3 ? c : c / 2) * 65535))
    const mesh = pack.createMesh(name).addPrimitive(
      pack
        .createPrimitive()
        .setAttribute('POSITION', pack.createAccessor().setType('VEC3').setArray(Float32Array.from(position)).setBuffer(buffer))
        .setAttribute('NORMAL', pack.createAccessor().setType('VEC3').setArray(Float32Array.from(normal)).setBuffer(buffer))
        .setAttribute('COLOR_0', pack.createAccessor().setType('VEC4').setArray(packed).setNormalized(true).setBuffer(buffer))
        .setIndices(pack.createAccessor().setType('SCALAR').setArray(Uint16Array.from(index)).setBuffer(buffer)),
    )
    scene.addChild(pack.createNode(name).setMesh(mesh))
  }
  await writeFile(join(out, 'modelos.glb'), await io.writeBinary(pack))
}

await mkdir(out, { recursive: true })
await Promise.all([buildTextures(), buildModels()])
for (const file of ['superficies.webp', 'alturas.webp', 'modelos.glb']) console.log(file, ((await stat(join(out, file))).size / 1024).toFixed(0), 'KB')
