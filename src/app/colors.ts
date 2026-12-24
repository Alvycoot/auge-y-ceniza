import bandos from '../data/bandos.json' with { type: 'json' }

export interface Swatch {
  nombre: string
  color: string
}

/** Los colores entre los que se elige de un clic. */
export const PALETTE: readonly Swatch[] = bandos.paleta

/** Pasa un color a OKLab, donde las distancias se parecen a las que nota el ojo. */
function toLab(hex: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7825717662 * m - 0.808675766 * s]
}

/** Lo que mejor se lee encima de un color: algo oscuro o algo claro. */
export const inkOn = (color: string): string => (toLab(color)[0] > 0.66 ? '#1b1a19' : '#fdf8ee')

/** Lo distintos que se ven dos colores: 0 si son iguales y 1 entre el blanco y el negro. */
export function difference(one: string, other: string): number {
  const [a, b] = [toLab(one), toLab(other)]
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/** ¿Costaría distinguirlos en mitad de una batalla? */
export const alike = (one: string, other: string): boolean => difference(one, other) < bandos.separacion

export const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value)
