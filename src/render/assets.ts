import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, Mesh, RepeatWrapping, RGBAFormat, type BufferGeometry, type DataTexture } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import materiales from '../data/materiales.json'
import { createCausticsTexture, createNoiseTexture } from './noise-texture.ts'
import { unpackLists } from './lists.ts'
import type { BuildingFile } from './buildings/building-file.ts'
import type { UnitFile } from './units/unit-file.ts'

export interface Assets {
  /** Una capa por superficie: relieve (rg), rugosidad (b) y altura (a). */
  surfaces: DataArrayTexture
  noise: DataTexture
  /** Las luces del fondo del agua. */
  caustics: DataTexture
  models: Map<string, BufferGeometry>
  units: UnitFile
  buildings: BuildingFile
}

export type SurfaceId = keyof typeof materiales.texturas
export const layerOf = (id: SurfaceId) => materiales.capas.indexOf(id)

const url = (file: string) => `${import.meta.env.BASE_URL}assets/${file}`

async function readPixels(file: string): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const res = await fetch(url(file))
  if (!res.ok) throw new Error(`No se pudo cargar ${file} (${res.status})`)
  // Son datos, no una foto: el navegador no debe corregirles el color.
  const bitmap = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const { width, height } = bitmap
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  return { width, height, data: context.getImageData(0, 0, width, height).data }
}

async function loadSurfaces(): Promise<DataArrayTexture> {
  const [surface, height] = await Promise.all([readPixels('superficies.webp'), readPixels('alturas.webp')])
  const data = new Uint8Array(surface.data.buffer)
  for (let i = 0; i < data.length; i += 4) data[i + 3] = height.data[i]!
  const texture = new DataArrayTexture(data, surface.width, surface.width, materiales.capas.length)
  texture.format = RGBAFormat
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 8
  texture.needsUpdate = true
  return texture
}

async function loadModels(): Promise<Map<string, BufferGeometry>> {
  const gltf = await new GLTFLoader().loadAsync(url('modelos.glb'))
  const models = new Map<string, BufferGeometry>()
  gltf.scene.traverse((object) => {
    if (object instanceof Mesh) models.set(object.name, object.geometry as BufferGeometry)
  })
  return models
}

async function loadLists(file: string): Promise<unknown> {
  const res = await fetch(url(file))
  if (!res.ok) throw new Error(`No se pudo cargar ${file} (${res.status})`)
  return unpackLists(await res.arrayBuffer())
}

let pending: Promise<Assets> | null = null

/** Carga los materiales una sola vez, aunque se pidan varias. */
export function loadAssets(): Promise<Assets> {
  pending ??= Promise.all([loadSurfaces(), loadModels(), loadLists('unidades.bin'), loadLists('edificios.bin')]).then(([surfaces, models, units, buildings]) => ({
    surfaces,
    models,
    units: units as UnitFile,
    buildings: buildings as BuildingFile,
    noise: createNoiseTexture(),
    caustics: createCausticsTexture(),
  }))
  pending.catch(() => (pending = null))
  return pending
}
