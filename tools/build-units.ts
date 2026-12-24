/**
 * Prepara las unidades: junta piezas de los personajes de KayKit con otras hechas por
 * código, quita lo que no se ve, saca niveles de detalle y graba las animaciones.
 *
 *   node tools/build-units.ts <carpeta de trabajo>
 *
 * La carpeta guarda los originales y puede estar fuera del proyecto. Solo se publica el
 * resultado, `public/assets/unidades.bin`.
 */
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Color, Matrix4, SRGBColorSpace, Vector3 } from 'three/webgpu'
import type { Shape } from '../src/render/shape.ts'
import { packLists } from '../src/render/lists.ts'
import { FIRST_LOAD, PARTS, type Clip, type Rig, type UnitFile } from '../src/render/units/unit-file.ts'
import { shootPose, SHOT } from './units/fight.ts'
import { arrow, bow, crest, lance, loads, quiver, strawHat, tools } from './units/gear.ts'
import { createHorse, GAITS, HORSE_BONES, strideOf } from './units/horse.ts'
import { human, HUMAN_BONES, loadCharacter, type Character, type Corner } from './units/kaykit.ts'
import { buildModel, dropHidden, type Vertex } from './units/mesh.ts'
import { KIND } from './units/paint.ts'
import { ridePose, THRUST, thrustPose, TUMBLE, tumblePose } from './units/ride.ts'
import { createSiege, fireSiege, poseSiege, SIEGE_BONES, SIEGE_SHOT, stone, TURN, WRECK, wreckSiege } from './units/siege.ts'

const work = process.argv[2]
if (!work) throw new Error('Falta la carpeta de trabajo')
const SOURCE = 'https://raw.githubusercontent.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/main/addons/kaykit_character_pack_adventures/Characters/gltf'
/** De las medidas de KayKit a casillas del mapa. */
const SIZE = 0.5
/** Triángulos de cada nivel de detalle. */
const LEVELS = { person: [2000, 850, 320], rider: [2900, 1350, 760], siege: [1000, 640, 380], tool: [90, 60, 26], load: [220, 120, 40] }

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

type Dye = keyof typeof KIND
/** Reconoce cada material por su tono en la paleta de KayKit. */
function dyeOf(part: string, [r, g, b]: [number, number, number], tunic: Dye): Dye {
  const { h, s, l } = new Color(r, g, b).getHSL({ h: 0, s: 0, l: 0 }, SRGBColorSpace)
  if ((h > 0.95 || h < 0.012) && s > 0.5) return 'primary'
  if (part.includes('Shield') && h > 0.02 && h < 0.1 && s > 0.2) return 'primary'
  if (h > 0.4 && h < 0.52 && s > 0.6) return h < 0.455 ? 'primary' : tunic
  if (h > 0.5 && h < 0.6 && l > 0.3) return 'metal'
  return 'own'
}

const LINEN = new Color('#b9a37e')

/** Pinta las piezas originales con los tonos del juego. */
function paint(parts: { name: string; corners: Corner[] }[], tunic: Dye): Vertex[] {
  const out: (Vertex & { light: number })[] = []
  for (const { name, corners } of parts) {
    for (let i = 0; i < corners.length; i += 3) {
      const face = corners.slice(i, i + 3)
      const mean = [0, 1, 2].map((c) => face.reduce((sum, corner) => sum + corner.rgb[c]!, 0) / 3) as [number, number, number]
      const middle = face.reduce((sum, { p }) => sum.add(p), new Vector3()).divideScalar(3)
      // El peto lleva un tabardo: así se sabe de quién es el soldado también de frente.
      const tabard = name === 'Knight_Body' && middle.z > 0.08 && Math.abs(middle.x) < 0.2 && middle.y < 1.05
      const found = dyeOf(name, mean, tunic)
      const dye = tabard && found === 'metal' ? 'primary' : found
      const cloth = dye === 'own' && tunic === 'own' && dyeOf(name, mean, 'secondary') === 'secondary'
      for (const { p, w, rgb } of face) {
        const light = 0.21 * rgb[0] + 0.72 * rgb[1] + 0.07 * rgb[2]
        // Los tonos del paquete son muy vivos: se apagan un poco para casar con el terreno.
        const calm = rgb.map((c) => (light + (c - light) * 0.72) * 1.12) as [number, number, number]
        out.push({ p, w, color: calm, kind: cloth ? -1 : KIND[dye], light })
      }
    }
  }
  // Donde el color lo pone el juego se guarda solo la claridad, comparada con la media de esa tela.
  for (const kind of [-1, KIND.primary, KIND.secondary]) {
    const same = out.filter((vertex) => vertex.kind === kind)
    const mean = same.reduce((sum, { light }) => sum + light, 0) / Math.max(1, same.length)
    for (const vertex of same) {
      const shade = Math.min(1.5, Math.max(0.5, vertex.light / mean))
      vertex.color = kind === -1 ? [LINEN.r * shade, LINEN.g * shade, LINEN.b * shade] : [shade, shade, shade]
      if (kind === -1) vertex.kind = KIND.own
    }
  }
  return out
}

/** Vértices de una pieza hecha por código. */
function soupOf(geometry: ReturnType<Shape['build']>, weigh: (p: Vector3) => Vertex['w']): Vertex[] {
  const p = geometry.getAttribute('position')
  const c = geometry.getAttribute('color')
  return Array.from({ length: p.count }, (_, i): Vertex => {
    const at = new Vector3().fromBufferAttribute(p, i)
    return { p: at, w: weigh(at).filter(([, k]) => k > 0), color: [c.getX(i) * 2, c.getY(i) * 2, c.getZ(i) * 2], kind: Math.round(c.getW(i) * 8) }
  })
}
const wear = (shape: Shape, bone: number) => soupOf(shape.build(), () => [[bone, 1]])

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

const [knight, rogue, hooded] = await Promise.all(['Knight', 'Rogue', 'Rogue_Hooded'].map(character)) as [Character, Character, Character]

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
  { name: 'caer', source: 'Death_A', rate: 24, once: true },
  // De la otra caída solo interesa el final: cuando se vence hacia delante.
  { name: 'desplomarse', source: 'Death_B', rate: 24, once: true, part: [0.49, 0.8] },
]
const person = record(HUMAN_BONES.length, [
  ...HUMAN_CLIPS.map(({ name, source, rate, walks, hit, once, part: [from, to] = [0, 1] }): Take => {
    const whole = knight.seconds(source)
    // El último instante de una animación es ya el primero de la vuelta siguiente.
    const pose = (t: number) => knight.pose(source, Math.min(whole * (from + (to - from) * t), whole - 0.001))
    return { name, seconds: whole * (to - from), rate, stride: walks ? measureStride(knight, source) : 0, hit, once, pose }
  }),
  { name: 'tirar', seconds: SHOT.seconds, rate: 22, hit: SHOT.loose / SHOT.seconds, bare: [SHOT.loose / SHOT.seconds, SHOT.drawn / SHOT.seconds], pose: (t) => shootPose(knight, SHOT.seconds * t) },
])
const FIRED = 0.25
const siege = record(SIEGE_BONES.length, [
  { name: 'quieto', seconds: 2.4, rate: 4, pose: (t) => poseSiege(false, t) },
  { name: 'andar', seconds: 1.2, rate: 20, stride: TURN, pose: (t) => poseSiege(true, t) },
  { name: 'disparar', seconds: SIEGE_SHOT.seconds, rate: 22, once: true, hit: FIRED, after: SIEGE_SHOT.seconds - SIEGE_SHOT.loose, bare: [FIRED, FIRED + ((1 - FIRED) * (SIEGE_SHOT.loaded - SIEGE_SHOT.loose)) / (SIEGE_SHOT.seconds - SIEGE_SHOT.loose)], pose: (t) => fireSiege(uneven(SIEGE_SHOT.seconds, SIEGE_SHOT.loose, FIRED)(t)) },
  { name: 'caer', seconds: WRECK, rate: 24, once: true, pose: (t) => wreckSiege(WRECK * t) },
])
const rider = record(HUMAN_BONES.length + HORSE_BONES.length, [
  ...([['quieto', 'quieto', 10], ['paso', 'andar', 22], ['trote', 'trotar', 28], ['galope', 'correr', 32]] as const).map(([gait, name, rate]): Take => ({ name, seconds: GAITS[gait].seconds, rate, stride: strideOf(GAITS[gait]), pose: (t) => ridePose(knight, gait, t) })),
  { name: 'lancear', seconds: THRUST.seconds, rate: 24, hit: THRUST.hit / THRUST.seconds, pose: (t) => thrustPose(knight, THRUST.seconds * t) },
  { name: 'caer', seconds: TUMBLE, rate: 24, once: true, pose: (t) => tumblePose(knight, TUMBLE * t) },
])

const pick = (who: Character, names: string[]) => names.map((name) => ({ name, corners: who.part(name) }))
const body = (prefix: string) => ['Body', 'ArmLeft', 'ArmRight', 'LegLeft', 'LegRight'].map((part) => `${prefix}_${part}`)
const leftHand = knight.joints[human('handslotl')]!
const rightHand = knight.joints[human('handslotr')]!

const horse = createHorse().flatMap(({ geometry, weigh }) => soupOf(geometry, (p) => weigh(p).map(([bone, k]): [number, number] => [bone + HUMAN_BONES.length, k])))
const WALKS = ['quieto', 'andar', 'correr']
const FALLS = ['caer', 'desplomarse']
const TRADES = ['talar', 'picar', 'martillar', 'recoger']
/** Lo que se pone y se quita, cada cosa con su número. */
const extra = (name: string, shape: Shape, bone: number) => [{ part: PARTS.indexOf(name), soup: wear(shape, bone), targets: LEVELS.tool }]
const worn = [
  ...tools(rightHand).map((shape, k) => ({ part: k + 1, soup: wear(shape, human('handslotr')), targets: LEVELS.tool })),
  ...loads().map((shape, k) => ({ part: FIRST_LOAD + k, soup: wear(shape, human('chest')), targets: LEVELS.load })),
]
const RECIPES = {
  aldeano: { rig: 'persona', clips: [...WALKS, ...TRADES, ...FALLS], levels: LEVELS.person, parts: worn, soup: [...paint(pick(rogue, [...body('Rogue'), 'Rogue_Head']), 'own'), ...wear(strawHat(), human('head'))] },
  soldado: { rig: 'persona', clips: [...WALKS, 'martillar', 'cortar', ...FALLS], levels: LEVELS.person, parts: [], soup: [...paint(pick(knight, [...body('Knight'), 'Knight_Head', 'Knight_Helmet', 'Knight_Cape', '1H_Sword', 'Rectangle_Shield']), 'own'), ...wear(crest(), human('head'))] },
  jinete: { rig: 'jinete', clips: Object.keys(rider.clips), levels: LEVELS.rider, parts: [], soup: [...paint(pick(knight, [...body('Knight'), 'Knight_Head', 'Knight_Helmet', 'Knight_Cape', 'Round_Shield']), 'own'), ...wear(crest(), human('head')), ...wear(lance(rightHand), human('handslotr')), ...horse] },
  arquero: { rig: 'persona', clips: [...WALKS, 'tirar', ...FALLS], levels: LEVELS.person, parts: extra('flecha', arrow(rightHand), human('handslotr')), soup: [...paint(pick(hooded, [...body('Rogue'), 'Rogue_Head_Hooded', 'Rogue_Cape']), 'secondary'), ...wear(bow(leftHand), human('handslotl')), ...wear(quiver(), human('chest'))] },
  catapulta: { rig: 'maquina', clips: Object.keys(siege.clips), levels: LEVELS.siege, parts: extra('bala', stone(), SIEGE_BONES.indexOf('brazo')), soup: createSiege().flatMap(({ geometry, bone }) => soupOf(geometry, () => [[bone, 1]])) },
}

const rigs: UnitFile['rigs'] = { persona: person, jinete: rider, maquina: siege }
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

const models: UnitFile['models'] = {}
for (const [name, { rig, clips, levels, parts, soup }] of Object.entries(RECIPES)) {
  const poses = samples(rigs[rig]!, clips)
  const visible = dropHidden(soup, poses)
  // Lo de quita y pon se mira aparte: no tapa el cuerpo, porque a veces no está.
  const extra = parts.map((group) => ({ ...group, soup: dropHidden(group.soup, poses.slice(0, 1)) }))
  models[name] = await buildModel(rig, clips, [{ part: 0, soup: visible, targets: levels }, ...extra])
  console.log(`${name}: ${soup.length / 3} triángulos, ${visible.length / 3} a la vista → ${models[name].levels.map((l) => l.count / 3).join(' / ')} con ${models[name].position.length / 3} vértices`)
}
for (const [name, rig] of Object.entries(rigs)) console.log(name, Object.entries(rig.clips).map(([clip, { frames, seconds, stride }]) => `${clip}: ${frames} posturas, ${seconds.toFixed(2)} s, ${(stride / seconds).toFixed(2)} casillas/s`).join(' | '))
const file = packLists({ rigs, models } satisfies UnitFile)
await writeFile('public/assets/unidades.bin', file)
console.log('unidades.bin', (file.length / 1024).toFixed(0), 'KB')
