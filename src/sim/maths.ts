/**
 * Matemáticas repetibles.
 *
 * `Math.sin`, `Math.pow` y compañía pueden dar decimales distintos según el
 * navegador. La simulación usa solo sumas, productos, divisiones y raíces, que
 * sí son idénticas en todos; así dos equipos podrán jugar la misma partida.
 */

export const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v)

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/** Transición suave de 0 a 1 entre `from` y `to`. */
export function smoothstep(from: number, to: number, v: number): number {
  const t = clamp((v - from) / (to - from), 0, 1)
  return t * t * (3 - 2 * t)
}

/** Seno de un ángulo medido en vueltas (0.25 = 90°). */
export function sinTurn(turn: number): number {
  let t = turn - Math.floor(turn)
  let sign = 1
  if (t >= 0.5) {
    t -= 0.5
    sign = -1
  }
  if (t > 0.25) t = 0.5 - t
  const x = t * 6.283185307179586
  const x2 = x * x
  return sign * x * (1 - (x2 / 6) * (1 - (x2 / 20) * (1 - (x2 / 42) * (1 - (x2 / 72) * (1 - x2 / 110)))))
}

export const cosTurn = (turn: number) => sinTurn(turn + 0.25)

/** Distancia de un punto a un segmento. */
export function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax
  const vy = by - ay
  const len2 = vx * vx + vy * vy
  const t = len2 === 0 ? 0 : clamp(((px - ax) * vx + (py - ay) * vy) / len2, 0, 1)
  const dx = px - (ax + vx * t)
  const dy = py - (ay + vy * t)
  return Math.sqrt(dx * dx + dy * dy)
}
