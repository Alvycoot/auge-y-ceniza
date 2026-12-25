import { CIVS, type Traits } from '../sim/civs.ts'
import { damageOf, type Blow, type TargetClass } from '../sim/combat/weapons.ts'
import { WALLS } from '../sim/economy/rules.ts'
import { UNIT_STATS, type Units } from '../sim/units.ts'
import { listOf } from './messages.ts'

/** Una cifra de la ficha de una tropa. */
export interface Figure {
  id: 'ataque' | 'cadencia' | 'alcance' | 'armadura' | 'flechas' | 'piedras' | 'velocidad' | 'vision'
  name: string
  value: string
  /** Lo que quiere decir, con todas las palabras. */
  means: string
  /** Cómo se llama la ventaja de su civilización que la mejora, si hay alguna. */
  boost?: string
}

const number = new Intl.NumberFormat('es-ES')
const points = (count: number) => (count === 1 ? '1 punto' : `${number.format(count)} puntos`)
const BLOWS: Record<Blow, string> = { filo: 'Cada golpe', flecha: 'Cada flecha', piedra: 'Cada piedra' }
const TARGETS: Record<Exclude<TargetClass, 'edificio'>, string> = { civil: 'los aldeanos', infanteria: 'la infantería', caballeria: 'la caballería', arqueria: 'los arqueros', asedio: 'las catapultas' }
const spares = (blow: Blow, count: number) => (count > 0 ? `${BLOWS[blow]} le quita ${points(count)} menos de vida.` : `${BLOWS[blow]} le hace todo el daño.`)

/** Las cifras de un tipo de tropa en un bando, con las ventajas de su civilización ya puestas. Quien no pelea no tiene las de ataque. */
export function figuresOf({ civ, units }: Pick<Traits, 'civ' | 'units'>, index: number): Figure[] {
  const { arma, defensa, velocidad, vista, clase } = units[index]!
  const { tipo, dano, cadencia, alcance, minimo, area, vuelo, ventaja } = arma
  const plain = UNIT_STATS[index]!
  const boost = civ ? CIVS[civ].ventajas.find(({ efectos }) => efectos.tropa?.clase === clase)?.nombre : undefined
  const figure = (id: Figure['id'], name: string, value: string, means: string, better = false): Figure => (better && boost ? { id, name, value, means, boost } : { id, name, value, means })
  const reach = number.format(alcance)
  const extra = Object.entries(TARGETS).flatMap(([target, name]) => {
    const times = ventaja[target as TargetClass]
    return times ? [`${name} (${Math.round(dano * times)})`] : []
  })
  const attack = [
    figure('ataque', 'Ataque', number.format(dano), `${BLOWS[tipo]} quita ${points(dano)} de vida, menos la armadura de quien lo recibe${area ? ', y da a varios a la vez' : ''}. ${extra.length > 0 ? `Más a ${listOf(extra)}. ` : ''}A un edificio le quita ${number.format(damageOf(arma, 'edificio', WALLS))}.`),
    figure('cadencia', 'Cadencia', `${number.format(cadencia)} s`, `${vuelo ? 'Dispara' : 'Da un golpe'} cada ${number.format(cadencia)} segundos.`),
    !vuelo
      ? figure('alcance', 'Alcance', 'cerca', 'Pelea cuerpo a cuerpo.')
      : figure('alcance', 'Alcance', minimo ? `${number.format(minimo)} a ${reach}` : reach, `Dispara a ${minimo ? `entre ${number.format(minimo)} y ` : ''}${reach} casillas${minimo ? ': a quien tiene más cerca no puede darle' : ' como mucho'}.`, alcance > plain.arma.alcance),
  ]
  return [
    ...(dano > 0 ? attack : []),
    figure('armadura', 'Armadura', number.format(defensa.filo), spares('filo', defensa.filo), defensa.filo > plain.defensa.filo),
    figure('flechas', 'Ante flechas', number.format(defensa.flecha), spares('flecha', defensa.flecha), defensa.flecha > plain.defensa.flecha),
    // Por ahora no hay nadie a quien proteja de una catapulta: sería un cero en todas las fichas.
    ...(defensa.piedra > 0 ? [figure('piedras', 'Ante piedras', number.format(defensa.piedra), spares('piedra', defensa.piedra), defensa.piedra > plain.defensa.piedra)] : []),
    figure('velocidad', 'Velocidad', number.format(velocidad), `Recorre ${number.format(velocidad)} casillas por segundo.`),
    figure('vision', 'Visión', number.format(vista), `Ve lo que hay a ${number.format(vista)} casillas.`),
  ]
}

/** La vida que les queda a unas cuantas, sumada, y la que tendrían sin un rasguño. */
export function lifeOf({ data: { Health, Unit } }: Units, ids: readonly number[]): { now: number; whole: number } {
  return ids.reduce(({ now, whole }, id) => ({ now: now + Health.now[id]!, whole: whole + UNIT_STATS[Unit.type[id]!]!.vida }), { now: 0, whole: 0 })
}
