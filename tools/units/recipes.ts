import { Vector3 } from 'three/webgpu'
import { tinted, type Shape } from '../../src/render/shape.ts'
import { FIRST_LOAD, PARTS } from '../../src/render/units/unit-file.ts'
import { APART, cart, TEAM_BONES, wheels } from './chariot.ts'
import { BRONZE, GILT, STEEL } from './craft.ts'
import { BARBARIAN, body, cut, dress, KNIGHT, pick, repaint, ROGUE, type Outfit } from './dress.ts'
import { collar, horsePlume, khat, khepresh, khopesh, kilt, nemes, targe, wig } from './egyptians.ts'
import { arrow, bow, lance, loads, quiver, strawHat, tools } from './gear.ts'
import { createHorse, HORSE_BONES } from './horse.ts'
import { human, HUMAN_BONES, type Character } from './kaykit.ts'
import type { Group, Vertex } from './mesh.ts'
import { mask } from './paint.ts'
import { galea, parma, pauldron, petasus, plates, plume, pointed, scutum, skirt } from './romans.ts'
import { createSiege, SIEGE_BONES, stone } from './siege.ts'
import { baggage, browFeather, fanStandard, ravenBanner, vexillum } from './standards.ts'
import { roundel, spangenhelm, woolCap } from './vikings.ts'
import { pennant, wagon } from './wagon.ts'

/**
 * Con qué se monta cada tropa de cada civilización: piezas de KayKit con otros materiales y el
 * equipo hecho por código. Quien se distingue por el color del bando lo lleva en lo más grande,
 * que es lo que se ve desde arriba.
 */
export interface Recipe {
  rig: string
  clips: string[]
  /** Triángulos de cada nivel de detalle. */
  levels: readonly number[]
  soup: Vertex[]
  /** El escudo o el estandarte se simplifica aparte: es lo que más se ve y su dibujo se estropea enseguida. */
  emblem?: Omit<Group, 'part'>
  /** Lo de quita y pon. */
  parts: Group[]
}
export interface Cast {
  knight: Character
  rogue: Character
  hooded: Character
  barbarian: Character
}

const LEVELS = { person: [2000, 850, 320], guarded: [1840, 740, 270], rider: [2740, 1230, 700], cart: [3900, 1800, 960], siege: [1000, 640, 380], shield: [180, 120, 60], scout: [2740, 1230, 640], tool: [90, 60, 26], load: [220, 120, 40] }
const WALKS = ['quieto', 'andar', 'correr']
const FALLS = ['caer', 'desplomarse']
const TRADES = ['talar', 'picar', 'martillar', 'recoger']
const RIDES = ['quieto', 'andar', 'trotar', 'correr', 'lancear', 'caer']

/** Vértices de una pieza hecha por código. */
function soupOf(shape: Shape | ReturnType<Shape['build']>, weigh: (p: Vector3) => Vertex['w']): Vertex[] {
  const geometry = 'build' in shape ? shape.build() : shape
  const p = geometry.getAttribute('position')
  const c = geometry.getAttribute('color')
  return Array.from({ length: p.count }, (_, i): Vertex => {
    const at = new Vector3().fromBufferAttribute(p, i)
    return { p: at, w: weigh(at).filter(([, k]) => k > 0), color: [c.getX(i) * 2, c.getY(i) * 2, c.getZ(i) * 2], kind: Math.round(c.getW(i) * 8) }
  })
}
/** Rígido, en un solo hueso. */
export const wear = (shape: Shape, bone: number) => soupOf(shape, () => [[bone, 1]])
/** Ropa que sigue al cuerpo: cada punto se mueve como el del cuerpo que tiene más cerca. */
export const drape = (shape: Shape, onto: readonly Vertex[]) => soupOf(shape, (p) => onto.reduce((best, vertex) => (vertex.p.distanceToSquared(p) < best.p.distanceToSquared(p) ? vertex : best)).w)

const HEAD = human('head')
const CHEST = human('chest')
const RIGHT = human('handslotr')
const LEFT = human('handslotl')
/** El hueso del escudo va detrás de todos los demás. */
const GUARD = HUMAN_BONES.length
const RIDER_GUARD = HUMAN_BONES.length + HORSE_BONES.length

const horseSoup = (from: number, ridden = true) => createHorse(ridden).flatMap(({ geometry, weigh }) => soupOf(geometry, (p) => weigh(p).map(([bone, k]): [number, number] => [bone + from, k])))

const ROMAN = '#e4ae88'
const NORSE = '#efbf9e'
const NILE = '#9c653f'
const LEATHER = '#75492d'
const WOOL = '#b79c72'

/** Cabeza para llevar algo encima: sin coronilla y, si lo tapa todo, sin más pelo que las cejas. */
export const covered = (who: Character, name: string, bald = false) => cut(pick(who, [name]), ({ x, y, z }, cell) => y < 1.88 && (!bald || cell !== ROGUE.hair || (z > 0.42 && y < 1.8 && Math.abs(x) < 0.36)))

export function recipes({ knight, rogue, hooded, barbarian }: Cast): Record<string, Recipe> {
  const rightHand = knight.joints[RIGHT]!
  const leftHand = knight.joints[LEFT]!
  const arms = (prefix: string) => [`${prefix}_ArmLeft`, `${prefix}_ArmRight`]
  const legs = (prefix: string) => [`${prefix}_LegLeft`, `${prefix}_LegRight`]

  const extra = (name: string, shape: Shape, bone: number): Group[] => [{ part: PARTS.indexOf(name), soup: wear(shape, bone), targets: LEVELS.tool }]
  const work: Group[] = [
    ...tools(rightHand).map((shape, k) => ({ part: k + 1, soup: wear(shape, RIGHT), targets: LEVELS.tool })),
    ...loads().map((shape, k) => ({ part: FIRST_LOAD + k, soup: wear(shape, CHEST), targets: LEVELS.load })),
  ]
  const villager = (soup: Vertex[]): Recipe => ({ rig: 'persona', clips: [...WALKS, ...TRADES, ...FALLS], levels: LEVELS.person, parts: work, soup })
  const shielded = (shield: Shape, soup: Vertex[]): Recipe => ({ rig: 'guardia', clips: [...WALKS, 'martillar', 'cortar', ...FALLS], levels: LEVELS.guarded, parts: [], soup, emblem: { soup: wear(shield, GUARD), targets: LEVELS.shield } })
  const archer = (soup: Vertex[]): Recipe => ({ rig: 'persona', clips: [...WALKS, 'tirar', ...FALLS], levels: LEVELS.person, parts: extra('flecha', arrow(rightHand), RIGHT), soup: [...soup, ...wear(bow(leftHand), LEFT), ...wear(quiver(), CHEST)] })
  const rider = (shield: Shape, soup: Vertex[], horse: Vertex[] = []): Recipe => ({ rig: 'jinete', clips: RIDES, levels: LEVELS.rider, parts: [], soup: [...soup, ...wear(lance(rightHand), RIGHT), ...horseSoup(HUMAN_BONES.length), ...horse], emblem: { soup: wear(shield, RIDER_GUARD), targets: LEVELS.shield } })

  /** Va a caballo como el jinete, pero sin escudo ni lanza: lo que lleva es un estandarte y su equipaje. */
  const scout = (standard: Shape, soup: Vertex[]): Recipe => ({ rig: 'jinete', clips: RIDES.filter((clip) => clip !== 'lancear'), levels: LEVELS.scout, parts: [], soup: [...soup, ...horseSoup(HUMAN_BONES.length), ...wear(baggage(), HUMAN_BONES.length + HORSE_BONES.indexOf('caballo'))], emblem: { soup: wear(standard, RIGHT), targets: LEVELS.scout } })

  // --- Romanos: túnica corta, brazos y piernas al aire, bronce y hierro. ---
  const roman: Outfit = { [ROGUE.skin]: ROMAN, [ROGUE.gloves]: ROMAN, [ROGUE.shorts]: ROMAN, [ROGUE.boots]: LEATHER, [ROGUE.strap]: LEATHER, [ROGUE.belt]: LEATHER, [ROGUE.tunic]: 'primary', [ROGUE.scarf]: 'secondary', [ROGUE.earring]: 'metal' }
  const romanLimbs = dress(pick(rogue, [...arms('Rogue'), ...legs('Rogue')]), roman)
  const romanHead = dress(covered(knight, 'Knight_Head'), { [KNIGHT.skin]: ROMAN, [KNIGHT.hair]: '#4a3323' })
  const mail = dress(pick(knight, ['Knight_Body']), { [KNIGHT.plate]: 'metal', [KNIGHT.trim]: 'metal', [KNIGHT.buckle]: 'metal', [KNIGHT.strap]: LEATHER, [KNIGHT.under]: 'primary', [KNIGHT.cape]: null, [KNIGHT.ribbon]: null })
  const sword = dress(pick(knight, ['1H_Sword']), { [KNIGHT.blade]: 'metal' })
  const cape = dress(pick(knight, ['Knight_Cape']), { [KNIGHT.cape]: 'primary' })
  const legionary = [...mail, ...romanLimbs, ...romanHead, ...drape(skirt(), mail)]

  // --- Vikingos: lana, pieles y barba. ---
  const norse: Outfit = { [BARBARIAN.skin]: NORSE, [BARBARIAN.gloves]: NORSE, [BARBARIAN.beard]: 'coat', [BARBARIAN.tunic]: 'primary', [BARBARIAN.sleeves]: 'primary', [BARBARIAN.studs]: 'metal', [BARBARIAN.blade]: 'metal', [BARBARIAN.wraps]: 'secondary', [BARBARIAN.trousers]: '#6e665c', [BARBARIAN.fur]: '#ddd2bd' }
  const norseman = (change: Outfit = {}) => dress([...pick(barbarian, body('Barbarian')), ...covered(barbarian, 'Barbarian_Head')], { ...norse, ...change })
  const axe = dress(pick(barbarian, ['1H_Axe']), norse)
  /** Capa de piel con el borde del color del bando, para que se le reconozca de espaldas. */
  const pelt = repaint(dress(pick(barbarian, ['Barbarian_Cape']), {}), ({ y }) => y < 0.45, 'primary')

  // --- Egipcios: lino blanco, mucha piel y oro. ---
  const nile: Outfit = { [ROGUE.skin]: NILE, [ROGUE.gloves]: NILE, [ROGUE.tunic]: NILE, [ROGUE.scarf]: NILE, [ROGUE.strap]: NILE, [ROGUE.belt]: 'secondary', [ROGUE.shorts]: '#e9e0cb', [ROGUE.boots]: '#b88a55', [ROGUE.earring]: 'metal', [ROGUE.hair]: '#2a2220' }
  const nileBody = (bald: boolean, change: Outfit = {}) => [...dress(pick(rogue, body('Rogue')), { ...nile, ...change }), ...dress(covered(rogue, 'Rogue_Head', bald), nile)]
  const torso = dress(pick(rogue, ['Rogue_Body']), nile)
  const clothes = [...drape(kilt(), torso), ...drape(collar(), torso)]
  const pony = HUMAN_BONES.length
  /** Los dos caballos de un tiro. */
  const team = (dressing: Shape | null = null) =>
    APART.flatMap((away, k) => {
      const from = pony + k * HORSE_BONES.length
      return [...horseSoup(from, false), ...(dressing ? wear(dressing, from + HORSE_BONES.indexOf('cabeza')) : [])].map((vertex) => ({ ...vertex, p: vertex.p.clone().add(away) }))
    })

  return {
    aldeano_romanos: villager([...dress(pick(rogue, [...body('Rogue'), 'Rogue_Head']), { ...roman, [ROGUE.tunic]: '#dccfb2', [ROGUE.scarf]: 'primary', [ROGUE.hair]: '#5a3825' }), ...wear(strawHat(), HEAD)]),
    soldado_romanos: shielded(parma(), [...legionary, ...sword, ...wear(galea(BRONZE, GILT), HEAD)]),
    legionario: shielded(scutum(), [...legionary, ...sword, ...drape(plates(), mail), ...wear(pauldron(1), human('upperarml')), ...wear(pauldron(-1), human('upperarmr')), ...wear(galea(STEEL, GILT), HEAD), ...wear(plume(tinted(mask('primary')), 0.3), HEAD)]),
    arquero_romanos: archer([...dress(pick(rogue, body('Rogue')), roman), ...romanHead, ...wear(pointed(), HEAD)]),
    jinete_romanos: rider(parma(), [...mail, ...romanLimbs, ...romanHead, ...cape, ...drape(skirt(), mail), ...wear(galea(STEEL, GILT), HEAD), ...wear(plume(tinted(mask('secondary')), 0.24), HEAD)]),

    explorador_romanos: scout(vexillum(rightHand), [...dress(pick(rogue, body('Rogue')), { ...roman, [ROGUE.tunic]: '#dccfb2' }), ...romanHead, ...cape, ...wear(petasus(), HEAD)]),

    aldeano_vikingos: villager([...norseman({ [BARBARIAN.tunic]: WOOL, [BARBARIAN.sleeves]: WOOL }), ...wear(woolCap(), HEAD)]),
    soldado_vikingos: shielded(roundel(), [...norseman(), ...axe, ...wear(spangenhelm(), HEAD)]),
    berserker: {
      rig: 'persona',
      clips: [...WALKS, 'descargar', 'cruzar', ...FALLS],
      levels: LEVELS.person,
      parts: [],
      soup: [...norseman({ [BARBARIAN.sleeves]: NORSE }), ...pelt, ...dress(pick(barbarian, ['Barbarian_Hat', '1H_Axe', '1H_Axe_Offhand']), norse)],
    },
    arquero_vikingos: archer([...dress(pick(barbarian, body('Barbarian')), { ...norse, [BARBARIAN.tunic]: 'secondary', [BARBARIAN.sleeves]: 'secondary' }), ...dress(pick(hooded, ['Rogue_Head_Hooded', 'Rogue_Cape']), { [ROGUE.skin]: NORSE, [ROGUE.scarf]: 'primary' })]),
    jinete_vikingos: rider(roundel(), [...norseman(), ...pelt, ...wear(spangenhelm(), HEAD)]),

    explorador_vikingos: scout(ravenBanner(rightHand), [...dress(pick(barbarian, body('Barbarian')), { ...norse, [BARBARIAN.tunic]: WOOL, [BARBARIAN.sleeves]: WOOL }), ...dress(pick(hooded, ['Rogue_Head_Hooded', 'Rogue_Cape']), { [ROGUE.skin]: NORSE, [ROGUE.scarf]: 'primary' })]),

    aldeano_egipcios: villager([...nileBody(false, { [ROGUE.tunic]: '#ece3cf', 'Rogue_ArmLeft/0,1': NILE, 'Rogue_ArmRight/0,1': NILE, [ROGUE.scarf]: 'primary' }), ...wear(khat(), HEAD)]),
    soldado_egipcios: shielded(targe(), [...nileBody(true), ...clothes, ...wear(khopesh(rightHand), RIGHT), ...wear(nemes(), HEAD)]),
    arquero_egipcios: archer([...nileBody(true), ...clothes, ...wear(wig(), HEAD)]),
    jinete_egipcios: rider(targe(), [...nileBody(false), ...clothes, ...wear(khepresh(), HEAD)], wear(horsePlume(), HUMAN_BONES.length + HORSE_BONES.indexOf('cabeza'))),
    explorador_egipcios: scout(fanStandard(rightHand), [...nileBody(true), ...clothes, ...wear(wig(), HEAD), ...wear(browFeather(), HEAD), ...wear(horsePlume(), HUMAN_BONES.length + HORSE_BONES.indexOf('cabeza'))]),
    carro: {
      rig: 'carro',
      clips: ['quieto', 'andar', 'trotar', 'correr', 'tirar', 'caer'],
      levels: LEVELS.cart,
      parts: extra('flecha', arrow(rightHand), RIGHT),
      soup: [
        ...nileBody(false),
        ...clothes,
        ...wear(khepresh(), HEAD),
        ...wear(bow(leftHand), LEFT),
        ...team(horsePlume()),
        ...wear(cart(), pony + TEAM_BONES),
        ...wear(wheels(), pony + TEAM_BONES + 1),
      ],
    },

    // Solo sale en la campaña, y la lleva un vikingo.
    carreta: {
      rig: 'carro',
      clips: ['quieto', 'andar', 'trotar', 'caer'],
      levels: LEVELS.cart,
      parts: [],
      soup: [
        ...norseman({ [BARBARIAN.tunic]: WOOL, [BARBARIAN.sleeves]: WOOL }),
        ...wear(woolCap(), HEAD),
        ...wear(pennant(leftHand), LEFT),
        ...team(),
        ...wear(wagon(), pony + TEAM_BONES),
        ...wear(wheels(), pony + TEAM_BONES + 1),
      ],
    },

    catapulta: {
      rig: 'maquina',
      clips: ['quieto', 'andar', 'disparar', 'caer'],
      levels: LEVELS.siege,
      parts: extra('bala', stone(), SIEGE_BONES.indexOf('brazo')),
      soup: createSiege().flatMap(({ geometry, bone }) => soupOf(geometry, () => [[bone, 1]])),
    },
  }
}
