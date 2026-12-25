/**
 * Prepara las unidades: junta piezas de los personajes de KayKit con otras hechas por
 * código, quita lo que no se ve, saca niveles de detalle y graba las animaciones.
 *
 *   node tools/build-units.ts <carpeta de trabajo> [modelo...]
 *
 * La carpeta guarda los originales y puede estar fuera del proyecto. Solo se publica el
 * resultado, `public/assets/unidades.bin`. Con nombres detrás se rehacen solo esos modelos.
 */
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { Matrix4 } from 'three/webgpu'
import { packLists, unpackLists } from '../src/render/lists.ts'
import type { Clip, Rig, UnitFile, UnitModel } from '../src/render/units/unit-file.ts'
import { CART_BONES, chariotCrash, chariotPose, chariotShoot, chariotStride, CRASH, TEAM_BONES } from './units/chariot.ts'
import { shootPose, SHOT } from './units/fight.ts'
import { dropGuard, guard, held } from './units/guard.ts'
import { GAITS, HORSE_BONES, strideOf } from './units/horse.ts'
import { human, HUMAN_BONES, loadCharacter, type Character } from './units/kaykit.ts'
import { buildModel, dropHidden } from './units/mesh.ts'
import { recipes, type Cast } from './units/recipes.ts'
import { ridePose, THRUST, thrustPose, TUMBLE, tumblePose } from './units/ride.ts'
import { fireSiege, poseSiege, SIEGE_BONES, SIEGE_SHOT, TURN, WRECK, wreckSiege } from './units/siege.ts'

const [work, ...only] = process.argv.slice(2)
const FILE = 'public/assets/unidades.bin'
if (!work) throw new Error('Falta la carpeta de trabajo')
const SOURCE = 'https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/main/addons/kaykit_character_pack_adventures/Characters/gltf'
/** De las medidas de KayKit a casillas del mapa. */
const SIZE = 0.5
async function character(name: string): Promise<Character> {
  await mkdir(work!, { recursive: true })
  const path = join(work!, `${name}.glb`)
  if (!existsSync(path)) {
    const res = await fetch(`${SOURCE}/${name}.glb`, { headers: { 'User-Agent': 'texture-downloader/1.0' } })
    if (!res.ok) throw new Error(`${res.status} al descargar ${name}.glb`)
    await writeFile(path, Buffer.from(await res.arrayBuffer()))
  }
  return loadCharacter(path)
}

const scaled = (pose: Matrix4[]) => pose.map((m) => new Matrix4().makeScale(SIZE, SIZE, SIZE).multiply(m))

interface Take {
  name: string
  seconds: number
  /** Posturas por segundo. */
  rate: number
  stride?: number
  /** Se hace una sola vez, sin volver a la primera postura. */
  once?: boolean
  /** Parte de la animación, de 0 a 1, en la que cae el golpe, y segundos que dura lo que queda. */
  hit?: number
  after?: number
  bare?: [from: number, to: number]
  /** Recibe el momento de la animación, de 0 a 1. */
  pose(t: number): Matrix4[]
}

/** Graba una animación tras otra. */
function record(bones: number, clips: readonly Take[]): Rig {
  const poses: number[] = []
  const list: Record<string, Clip> = {}
  let from = 0
  for (const { name, seconds, rate, stride = 0, once, hit, after = seconds * (1 - (hit ?? 0)), bare, pose } of clips) {
    const frames = Math.round(seconds * rate)
    const count = frames + (once ? 1 : 0)
    for (let f = 0; f < count; f++) {
      for (const m of scaled(pose(f / frames))) for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) poses.push(m.elements[col * 4 + row]!)
    }
    list[name] = { from, frames, seconds, stride: stride * SIZE, ...(once && { once }), ...(hit && { hit, after }), ...(bare && { bare }) }
    from += count
  }
  return { bones, clips: list, poses: Float32Array.from(poses) }
}

/**
 * Un disparo es un instante rápido y una recarga lenta: cada parte se lleva las posturas que
 * se le digan. Devuelve los segundos que corresponden a un momento de la animación.
 */
const uneven = (seconds: number, split: number, hit: number) => (t: number) => (t < hit ? (t / hit) * split : split + ((t - hit) / (1 - hit)) * (seconds - split))

/** Avance de un ciclo: lo que el pie apoyado recorre hacia atrás, llevado a todo el ciclo. */
function measureStride(who: Character, clip: string): number {
  const steps = 64
  const seconds = who.seconds(clip)
  const foot = Array.from({ length: steps }, (_, k) => who.joints[human('footl')]!.clone().applyMatrix4(who.pose(clip, (seconds * k) / steps)[human('footl')]!))
  const ground = Math.min(...foot.map((p) => p.y))
  const speeds: number[] = []
  foot.forEach((p, k) => {
    const next = foot[(k + 1) % steps]!
    if (p.y < ground + 0.045 && next.y < ground + 0.045 && next.z < p.z) speeds.push((p.z - next.z) * steps)
  })
  return speeds.reduce((a, b) => a + b, 0) / speeds.length
}

async function cast(): Promise<Cast> {
  const [knight, rogue, hooded, barbarian] = await Promise.all(['Knight', 'Rogue', 'Rogue_Hooded', 'Barbarian'].map(character)) as [Character, Character, Character, Character]
  return { knight, rogue, hooded, barbarian }
}

const HUMAN_CLIPS: { name: string; source: string; rate: number; walks?: boolean; hit?: number; once?: boolean; part?: [number, number] }[] = [
  { name: 'quieto', source: 'Idle', rate: 14 },
  { name: 'andar', source: 'Walking_A', rate: 24, walks: true },
  { name: 'correr', source: 'Running_A', rate: 26, walks: true },
  // Los trabajos son golpes sueltos que acaban en la misma postura en la que empiezan.
  { name: 'talar', source: '2H_Melee_Attack_Slice', rate: 22 },
  { name: 'picar', source: '2H_Melee_Attack_Chop', rate: 20 },
  { name: 'martillar', source: '1H_Melee_Attack_Chop', rate: 22, hit: 0.58 },
  { name: 'recoger', source: 'PickUp', rate: 16 },
  { name: 'cortar', source: '1H_Melee_Attack_Slice_Diagonal', rate: 24, hit: 0.4 },
  // Con un arma en cada mano: el golpe que cuenta es el primero.
  { name: 'descargar', source: 'Dualwield_Melee_Attack_Chop', rate: 22, hit: 0.42 },
  { name: 'cruzar', source: 'Dualwield_Melee_Attack_Slice', rate: 22, hit: 0.54 },
  { name: 'caer', source: 'Death_A', rate: 24, once: true },
  // De la otra caída solo interesa el final: cuando se vence hacia delante.
  { name: 'desplomarse', source: 'Death_B', rate: 24, once: true, part: [0.49, 0.8] },
]
const FIRED = 0.25
function recordAll(knight: Character): UnitFile['rigs'] {
  const takeOf = ({ name, source, rate, walks, hit, once, part: [from, to] = [0, 1] }: (typeof HUMAN_CLIPS)[number]): Take => {
    const whole = knight.seconds(source)
    // El último instante de una animación es ya el primero de la vuelta siguiente.
    const pose = (t: number) => knight.pose(source, Math.min(whole * (from + (to - from) * t), whole - 0.001))
    return { name, seconds: whole * (to - from), rate, stride: walks ? measureStride(knight, source) : 0, hit, once, pose }
  }
  const body = HUMAN_CLIPS.map(takeOf)
  const shot = { hit: SHOT.loose / SHOT.seconds, bare: [SHOT.loose / SHOT.seconds, SHOT.drawn / SHOT.seconds] as [number, number] }
  const guarded = ['quieto', 'andar', 'correr', 'martillar', 'cortar', 'caer', 'desplomarse']
  /** Los cuatro pasos de un caballo, con el nombre de su animación y las posturas por segundo. */
  const gaits = [['quieto', 'quieto', 10], ['paso', 'andar', 22], ['trote', 'trotar', 28], ['galope', 'correr', 32]] as const
  const mounted = (pose: Matrix4[]) => [...pose, held(knight, pose)]
  return {
    persona: record(HUMAN_BONES.length, [...body, { name: 'tirar', seconds: SHOT.seconds, rate: 22, ...shot, pose: (t) => shootPose(knight, SHOT.seconds * t) }]),
    guardia: record(HUMAN_BONES.length + 1, body.filter(({ name }) => guarded.includes(name)).map((take) => ({ ...take, pose: (t) => (take.once ? dropGuard(knight, take.pose(t), t) : guard(knight, take.pose(t))) }))),
    jinete: record(HUMAN_BONES.length + HORSE_BONES.length + 1, [
      ...gaits.map(([gait, name, rate]): Take => ({ name, seconds: GAITS[gait].seconds, rate, stride: strideOf(GAITS[gait]), pose: (t) => mounted(ridePose(knight, gait, t)) })),
      { name: 'lancear', seconds: THRUST.seconds, rate: 24, hit: THRUST.hit / THRUST.seconds, pose: (t) => mounted(thrustPose(knight, THRUST.seconds * t)) },
      { name: 'caer', seconds: TUMBLE, rate: 24, once: true, pose: (t) => mounted(tumblePose(knight, TUMBLE * t)) },
    ]),
    carro: record(HUMAN_BONES.length + TEAM_BONES + CART_BONES.length, [
      ...gaits.map(([gait, name, rate]): Take => ({ name, seconds: GAITS[gait].seconds, rate: rate * 0.8, stride: chariotStride(gait), pose: (t) => chariotPose(knight, gait, t) })),
      { name: 'tirar', seconds: SHOT.seconds, rate: 18, ...shot, pose: (t) => chariotShoot(knight, SHOT.seconds * t, t) },
      { name: 'caer', seconds: CRASH, rate: 20, once: true, pose: (t) => chariotCrash(knight, CRASH * t) },
    ]),
    maquina: record(SIEGE_BONES.length, [
      { name: 'quieto', seconds: 2.4, rate: 4, pose: (t) => poseSiege(false, t) },
      { name: 'andar', seconds: 1.2, rate: 20, stride: TURN, pose: (t) => poseSiege(true, t) },
      { name: 'disparar', seconds: SIEGE_SHOT.seconds, rate: 22, once: true, hit: FIRED, after: SIEGE_SHOT.seconds - SIEGE_SHOT.loose, bare: [FIRED, FIRED + ((1 - FIRED) * (SIEGE_SHOT.loaded - SIEGE_SHOT.loose)) / (SIEGE_SHOT.seconds - SIEGE_SHOT.loose)], pose: (t) => fireSiege(uneven(SIEGE_SHOT.seconds, SIEGE_SHOT.loose, FIRED)(t)) },
      { name: 'caer', seconds: WRECK, rate: 24, once: true, pose: (t) => wreckSiege(WRECK * t) },
    ]),
  }
}

/** Posturas sueltas de un esqueleto, para comprobar desde ellas qué se ve. */
function samples({ bones, clips, poses }: Rig, names: readonly string[]): Matrix4[][] {
  return names.map((name) => clips[name]!).flatMap(({ from, frames, once }) => (once ? [0.4, 1] : [0, 0.3, 0.6]).map((t) => {
    const at = (from + Math.floor(t * frames)) * bones * 12
    return Array.from({ length: bones }, (_, b) => {
      const e = poses.subarray(at + b * 12, at + b * 12 + 12)
      return new Matrix4().set(e[0]!, e[1]!, e[2]!, e[3]!, e[4]!, e[5]!, e[6]!, e[7]!, e[8]!, e[9]!, e[10]!, e[11]!, 0, 0, 0, 1)
    })
  }))
}

interface Job {
  rigs: UnitFile['rigs']
  names: string[]
}
interface Done {
  name: string
  model: UnitModel
  text: string
}

/** Monta unos cuantos modelos en un hilo aparte. */
async function build({ rigs, names }: Job): Promise<void> {
  const list = recipes(await cast())
  for (const name of names) {
    const { rig, clips, levels, parts, soup: body, emblem } = list[name]!
    const soup = [...body, ...(emblem?.soup ?? [])]
    const poses = samples(rigs[rig]!, clips)
    const visible = dropHidden(soup, poses)
    const mine = new Set(emblem?.soup)
    // Lo de quita y pon se mira aparte: no tapa el cuerpo, porque a veces no está.
    const extra = parts.map((group) => ({ ...group, soup: dropHidden(group.soup, poses.slice(0, 1)) }))
    const model = await buildModel(rig, clips, [{ part: 0, soup: visible.filter((vertex) => !mine.has(vertex)), targets: levels }, { part: 0, soup: visible.filter((vertex) => mine.has(vertex)), targets: emblem?.targets ?? levels }, ...extra])
    const text = `${name}: ${soup.length / 3} triángulos, ${visible.length / 3} a la vista → ${model.levels.map((l) => l.count / 3).join(' / ')} con ${model.position.length / 3} vértices`
    parentPort!.postMessage({ name, model, text } satisfies Done)
  }
}

async function main(): Promise<void> {
  const people = await cast()
  const rigs = recordAll(people.knight)
  for (const [name, rig] of Object.entries(rigs)) console.log(name, Object.entries(rig.clips).map(([clip, { frames, seconds, stride }]) => `${clip}: ${frames} posturas, ${seconds.toFixed(2)} s, ${(stride / seconds).toFixed(2)} casillas/s`).join(' | '))
  const all = Object.keys(recipes(people))
  const wrong = only.filter((name) => !all.includes(name))
  if (wrong.length) throw new Error(`No hay ningún modelo ${wrong.join(', ')}. Hay: ${all.join(', ')}`)
  const wanted = only.length ? only : all
  const kept = only.length ? await readFile(FILE) : null
  const old = kept ? (unpackLists(kept.buffer.slice(kept.byteOffset, kept.byteOffset + kept.byteLength) as ArrayBuffer) as UnitFile).models : {}
  const done = new Map<string, UnitModel>()
  const threads = Math.min(wanted.length, 8, Math.max(1, availableParallelism() - 2))
  await Promise.all(Array.from({ length: threads }, (_, k) => new Promise<void>((resolve, reject) => {
    const job: Job = { rigs, names: wanted.filter((_, n) => n % threads === k) }
    const worker = new Worker(new URL(import.meta.url), { argv: [work!], workerData: job })
    worker.on('message', ({ name, model, text }: Done) => {
      console.log(text)
      done.set(name, model)
    })
    worker.on('error', reject)
    worker.on('exit', () => resolve())
  })))
  const models = Object.fromEntries(all.flatMap((name) => { const model = done.get(name) ?? old[name]; return model ? [[name, model] as const] : [] }))
  const file = packLists({ rigs, models } satisfies UnitFile)
  await writeFile(FILE, file)
  console.log('unidades.bin', (file.length / 1024).toFixed(0), 'KB,', Object.keys(models).length, 'modelos')
}

if (isMainThread) await main()
else await build(workerData as Job)
