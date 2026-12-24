import { readFile } from 'node:fs/promises'
import { NodeIO } from '@gltf-transform/core'
import sharp from 'sharp'
import { AnimationClip, AnimationMixer, Bone, Matrix4, Mesh, SkinnedMesh, Vector3, type BufferAttribute, type Object3D } from 'three/webgpu'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Weights } from './horse.ts'

/** Huesos que mueven algo; el resto del esqueleto solo sirve para animar en el programa original. */
const SIDES = ['l', 'r'].flatMap((s) => ['upperarm', 'lowerarm', 'wrist', 'hand', 'handslot', 'upperleg', 'lowerleg', 'foot', 'toes'].map((b) => b + s))
export const HUMAN_BONES = ['root', 'hips', 'spine', 'chest', 'head', ...SIDES]
export const human = (name: string) => HUMAN_BONES.indexOf(name)

/** Lo que no se deforma: cabeza y manos con lo que llevan. */
const RIGID = new Set(['head', 'handslotl', 'handslotr'].map(human))
/** Cuerpo más alto y cabeza más pequeña que los del original, que son casi de juguete. */
export const STRETCH = new Vector3(0.98, 1.27, 1)
const HEAD_SIZE = 0.74

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

export interface Corner {
  p: Vector3
  w: Weights
  /** Color lineal del original. */
  rgb: [number, number, number]
  /** Material: la casilla de la paleta en la que cae, «columna,fila» de 8 por 4. */
  cell: string
}

export interface Character {
  /** Vértices de una pieza, de tres en tres y en la postura de reposo. */
  part(name: string): Corner[]
  /** Matrices de cada hueso en un momento de una animación, ya con las proporciones nuevas. */
  pose(clip: string, seconds: number): Matrix4[]
  seconds(clip: string): number
  /** Dónde está cada articulación en reposo. */
  joints: Vector3[]
}

export async function loadCharacter(path: string): Promise<Character> {
  const io = new NodeIO()
  const doc = await io.readBinary(new Uint8Array(await readFile(path)))
  const atlas = await sharp(doc.getRoot().listTextures()[0]!.getImage()!).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  // Sin imágenes, el cargador de Three.js también funciona fuera del navegador.
  for (const texture of doc.getRoot().listTextures()) texture.dispose()
  const bytes = await io.writeBinary(doc)
  const { scene, animations } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '')
  scene.updateMatrixWorld(true)

  const nodes = HUMAN_BONES.map((name) => scene.getObjectByName(name) as Bone)
  let bind: Matrix4[] = []
  scene.traverse((o) => {
    if (bind.length === 0 && o instanceof SkinnedMesh) bind = nodes.map((node) => o.skeleton.boneInverses[o.skeleton.bones.indexOf(node)]!.clone().invert())
  })
  const joints = bind.map((m) => new Vector3().setFromMatrixPosition(m))
  const inverse = bind.map((m) => m.clone().invert())
  const mixer = new AnimationMixer(scene)
  const find = (name: string) => {
    const clip = AnimationClip.findByName(animations, name)
    if (!clip) throw new Error(`No hay ninguna animación ${name} en ${path}`)
    return clip
  }
  let playing = ''

  const texel = (u: number, v: number): [number, number, number] => {
    const { width, height } = atlas.info
    const x = Math.min(width - 1, Math.floor((u - Math.floor(u)) * width))
    const y = Math.min(height - 1, Math.floor((v - Math.floor(v)) * height))
    return [0, 1, 2].map((c) => toLinear(atlas.data[(y * width + x) * 3 + c]! / 255)) as [number, number, number]
  }

  return {
    joints,
    part(name) {
      const found: Object3D[] = []
      scene.traverse((o) => o instanceof Mesh && (o.name === name || o.parent?.name === name) && found.push(o))
      if (found.length === 0) throw new Error(`No hay ninguna pieza ${name} en ${path}`)
      return found.flatMap((object) => {
        const mesh = object as Mesh | SkinnedMesh
        const { position, uv, skinIndex, skinWeight } = mesh.geometry.attributes as Record<string, BufferAttribute | undefined>
        let place = new Matrix4()
        let owner = -1
        if (!(mesh instanceof SkinnedMesh)) {
          // Cuelga de un hueso: se lleva a donde está ese hueso en reposo.
          let holder: Object3D = mesh
          while (!(holder instanceof Bone)) holder = holder.parent!
          owner = nodes.indexOf(holder)
          place = bind[owner]!.clone().multiply(holder.matrixWorld.clone().invert()).multiply(mesh.matrixWorld)
        }
        const weigh = (i: number): Weights => {
          if (!(mesh instanceof SkinnedMesh)) return [[owner, 1]]
          const pairs = [0, 1, 2, 3].map((k): [number, number] => [nodes.indexOf(mesh.skeleton.bones[skinIndex!.getComponent(i, k)]!), skinWeight!.getComponent(i, k)])
          return pairs.filter(([, weight]) => weight > 0.001)
        }
        return Array.from(mesh.geometry.index!.array as ArrayLike<number>, (i): Corner => {
          const [u, v] = [uv!.getX(i), uv!.getY(i)]
          return { p: new Vector3().fromBufferAttribute(position!, i).applyMatrix4(place), w: weigh(i), rgb: texel(u, v), cell: `${Math.floor(u * 8)},${Math.floor(v * 4)}` }
        })
      })
    },
    seconds: (clip) => find(clip).duration,
    pose(clip, seconds) {
      if (playing !== clip) {
        mixer.stopAllAction()
        mixer.clipAction(find(clip)).reset().play()
        playing = clip
      }
      mixer.setTime(seconds)
      scene.updateMatrixWorld(true)
      return nodes.map((node, i) => {
        const skin = node.matrixWorld.clone().multiply(inverse[i]!)
        const stretched = new Matrix4().makeScale(STRETCH.x, STRETCH.y, STRETCH.z)
        if (!RIGID.has(i)) return stretched.multiply(skin)
        const at = new Vector3().setFromMatrixPosition(node.matrixWorld).applyMatrix4(stretched)
        const turn = new Matrix4().extractRotation(skin)
        const size = HUMAN_BONES[i] === 'head' ? HEAD_SIZE : 1
        return new Matrix4().makeTranslation(at).multiply(turn).multiply(new Matrix4().makeScale(size, size, size)).multiply(new Matrix4().makeTranslation(joints[i]!.clone().negate()))
      })
    },
  }
}
