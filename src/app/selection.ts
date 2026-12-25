/** Grupos que se pueden guardar: del 1 al 9. */
export const GROUPS = 9

const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((id, k) => id === b[k])
const inOrder = (ids: Iterable<number>) => [...new Set(ids)].sort((a, b) => a - b)

/** Lo elegido, que son unidades o edificios, y los grupos guardados. Solo maneja números: no sabe dónde están ni de quién son. */
export class Selection {
  private chosen: ReadonlySet<number> = new Set()
  /** Las elegidas, de menor a mayor número. */
  ids: readonly number[] = []
  /** Los edificios elegidos, de menor a mayor número. */
  buildings: readonly number[] = []
  private readonly groups: (readonly number[])[] = Array.from({ length: GROUPS }, () => [])
  private readonly listeners = new Set<() => void>()

  get size(): number {
    return this.chosen.size
  }

  has(id: number): boolean {
    return this.chosen.has(id)
  }

  set(ids: Iterable<number>): void {
    this.replace(new Set(ids))
  }

  /** Elige unos edificios y suelta lo demás. */
  setBuildings(ids: Iterable<number>): void {
    const next = inOrder(ids)
    if (this.chosen.size === 0 && same(next, this.buildings)) return
    this.buildings = next
    this.keep(new Set())
    this.changed()
  }

  /** Con mayúsculas: añade un edificio a los elegidos o, si ya estaba, lo quita. */
  toggleBuilding(id: number): void {
    const { buildings } = this
    this.setBuildings(buildings.includes(id) ? buildings.filter((other) => other !== id) : [...buildings, id])
  }

  /** Con mayúsculas: añade las que falten y, si ya estaban todas, las quita. */
  toggle(ids: readonly number[]): void {
    const next = new Set(this.chosen)
    if (ids.every((id) => next.has(id))) for (const id of ids) next.delete(id)
    else for (const id of ids) next.add(id)
    this.replace(next)
  }

  private replace(next: Set<number>): void {
    if (this.buildings.length === 0 && next.size === this.chosen.size && [...next].every((id) => this.chosen.has(id))) return
    this.buildings = []
    this.keep(next)
    this.changed()
  }

  private keep(next: Set<number>): void {
    this.chosen = next
    this.ids = inOrder(next)
  }

  /** `n` va de 1 a 9. */
  group(n: number): readonly number[] {
    return this.groups[n - 1] ?? []
  }

  saveGroup(n: number): void {
    if (this.chosen.size === 0 || n < 1 || n > GROUPS) return
    this.groups[n - 1] = this.ids
    this.changed()
  }

  /** Elige el grupo entero. Devuelve `false` si está vacío. */
  recall(n: number, add = false): boolean {
    const group = this.group(n)
    if (group.length === 0) return false
    this.set(add ? [...this.chosen, ...group] : group)
    return true
  }

  /** Todos los grupos, del 1 al 9, para guardarlos con la partida. */
  get saved(): (readonly number[])[] {
    return [...this.groups]
  }

  /** Recupera los grupos de una partida guardada. */
  restore(groups: readonly (readonly number[])[]): void {
    for (const k of this.groups.keys()) this.groups[k] = [...(groups[k] ?? [])]
    this.changed()
  }

  /** Olvida a las que han caído. Sus números los puede llevar enseguida otra unidad. */
  drop(gone: ReadonlySet<number>): void {
    this.prune((id) => !gone.has(id))
  }

  /** Se queda solo con las que cumplan algo, también en los grupos. */
  prune(exists: (id: number) => boolean): void {
    const next = new Set([...this.chosen].filter(exists))
    let lost = next.size !== this.chosen.size
    this.groups.forEach((group, i) => {
      const left = group.filter(exists)
      if (left.length === group.length) return
      this.groups[i] = left
      lost = true
    })
    if (!lost) return
    this.keep(next)
    this.changed()
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private changed(): void {
    for (const listener of this.listeners) listener()
  }
}
