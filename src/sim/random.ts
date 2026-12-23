/**
 * Azar con semilla.
 *
 * La simulación nunca usa el azar del navegador: todo sale de aquí. Con la misma
 * semilla se obtiene la misma secuencia en cualquier equipo, porque solo se
 * emplean operaciones de enteros de 32 bits.
 */
export interface Rng {
  /** Número en [0, 1). */
  next: () => number
  /** Entero entre `min` y `max`, ambos incluidos. */
  int: (min: number, max: number) => number
  /** Decimal en [min, max). */
  range: (min: number, max: number) => number
}

/** Mezcla un texto en cuatro enteros de 32 bits (cyrb128). */
function hashText(text: string): [number, number, number, number] {
  let h1 = 1779033703
  let h2 = 3144134277
  let h3 = 1013904242
  let h4 = 2773480762
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  h1 ^= h2 ^ h3 ^ h4
  h2 ^= h1
  h3 ^= h1
  h4 ^= h1
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0]
}

/** Generador sfc32 iniciado con un texto. */
export function createRng(seed: string): Rng {
  let [a, b, c, d] = hashText(seed)

  const next = () => {
    const t = (((a + b) | 0) + d) | 0
    d = (d + 1) | 0
    a = b ^ (b >>> 9)
    b = (c + (c << 3)) | 0
    c = (c << 21) | (c >>> 11)
    c = (c + t) | 0
    return (t >>> 0) / 4294967296
  }

  // Los primeros valores aún se parecen entre semillas vecinas: se descartan.
  for (let i = 0; i < 15; i++) next()

  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    range: (min, max) => min + next() * (max - min),
  }
}
