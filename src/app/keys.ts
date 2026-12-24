import teclas from '../data/teclas.json' with { type: 'json' }

type Sections = typeof teclas
export type Section = keyof Sections
export type Action = { [S in Section]: keyof Sections[S] }[Section]
/** Hasta dos teclas por acción, por su posición física (`KeyW`): así valen en cualquier teclado. */
export type KeyMap = Record<Action, string[]>

export const SLOTS = 2
const entries = Object.values(teclas).flatMap((section) => Object.entries(section)) as [Action, { nombre: string; teclas: string[] }][]
export const ACTION_NAMES = Object.fromEntries(entries.map(([id, { nombre }]) => [id, nombre])) as Record<Action, string>
export const SECTIONS = Object.entries(teclas).map(([id, actions]) => ({ id: id as Section, actions: Object.keys(actions) as Action[] }))
const SECTION_OF = Object.fromEntries(SECTIONS.flatMap(({ id, actions }) => actions.map((action) => [action, id]))) as Record<Action, Section>
/** Estas secciones pueden repetir teclas entre sí: cada una vale con algo distinto elegido. */
const BY_CHOICE: ReadonlySet<Section> = new Set(['construir', 'edificios', 'tropas'])

/** ¿Se estorbarían si llevaran la misma tecla? */
export function clash(a: Action, b: Action): boolean {
  const [one, other] = [SECTION_OF[a], SECTION_OF[b]]
  return one === other || !BY_CHOICE.has(one) || !BY_CHOICE.has(other)
}

export const defaultKeys = (): KeyMap => Object.fromEntries(entries.map(([id, action]) => [id, [...action.teclas]])) as KeyMap

/** Los números son de los grupos y estas otras las usa el navegador o el sistema. */
const RESERVED = /^(Digit\d|Numpad\d|F\d+|Tab|Enter|NumpadEnter|(Control|Shift|Alt|Meta)(Left|Right)|ContextMenu|CapsLock|PrintScreen)$/
export const canAssign = (code: string) => code !== '' && !RESERVED.test(code)

/** Pone una tecla a una acción y se la quita a las que estorbe. */
export function assignKey(keys: KeyMap, action: Action, slot: number, code: string): KeyMap {
  if (!canAssign(code)) return keys
  const next = Object.fromEntries(Object.entries(keys).map(([id, codes]) => [id, clash(id as Action, action) ? codes.filter((c) => c !== code) : codes])) as KeyMap
  // La posición se cuenta sobre las que había, por si se cambia una por sí misma.
  const own = keys[action].map((c) => (c === code ? '' : c))
  own[Math.min(slot, own.length)] = code
  next[action] = own.filter((c) => c !== '').slice(0, SLOTS)
  return next
}

/** Completa lo guardado con lo de fábrica y descarta lo que no se entienda. */
export function normalizeKeys(raw: unknown): KeyMap {
  const saved = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<Action, unknown>>
  const keys = defaultKeys()
  const used = new Map<string, Action[]>()
  for (const action of Object.keys(keys) as Action[]) {
    const list = saved[action]
    if (Array.isArray(list)) keys[action] = list.filter((code): code is string => typeof code === 'string' && canAssign(code)).slice(0, SLOTS)
    keys[action] = keys[action].filter((code) => !used.get(code)?.some((other) => clash(other, action)))
    for (const code of keys[action]) used.set(code, [...(used.get(code) ?? []), action])
  }
  return keys
}

/** Acción de una tecla, o `null` si no hace nada. Si vale para varias, manda `active`, la sección de lo que haya elegido. */
export function actionOf(keys: KeyMap, code: string, active: Section | null = null): Action | null {
  const found = (Object.keys(keys) as Action[]).filter((action) => keys[action].includes(code))
  return found.find((action) => SECTION_OF[action] === active) ?? found[0] ?? null
}

const NAMES: Record<string, string> = {
  Space: 'Espacio',
  Escape: 'Esc',
  Backspace: 'Retroceso',
  Delete: 'Supr',
  Insert: 'Ins',
  Home: 'Inicio',
  End: 'Fin',
  PageUp: 'Re Pág',
  PageDown: 'Av Pág',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
}

/** Letra que hay en cada tecla del teclado de quien juega. Solo lo dicen Chrome y parecidos. */
export async function readLayout(): Promise<ReadonlyMap<string, string>> {
  const { keyboard } = navigator as Navigator & { keyboard?: { getLayoutMap?(): Promise<ReadonlyMap<string, string>> } }
  return (await keyboard?.getLayoutMap?.().catch(() => undefined)) ?? new Map()
}

/** Nombre corto de una tecla. `layout` da la letra real en teclados que no son QWERTY. */
export function keyLabel(code: string, layout?: ReadonlyMap<string, string>): string {
  const known = NAMES[code] ?? layout?.get(code)?.toUpperCase()
  return known ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ')
}
