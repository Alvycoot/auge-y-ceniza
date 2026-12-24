import sharp from 'sharp'

export type Rgb = [red: number, green: number, blue: number]

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

/** Abre la imagen de colores de un paquete y devuelve cómo leer un punto, en color lineal. */
export async function openAtlas(image: string | Uint8Array): Promise<(u: number, v: number) => Rgb> {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const { width, height } = info
  return (u, v) => {
    const x = Math.min(width - 1, Math.floor((u - Math.floor(u)) * width))
    const y = Math.min(height - 1, Math.floor((v - Math.floor(v)) * height))
    return [0, 1, 2].map((c) => toLinear(data[(y * width + x) * 3 + c]! / 255)) as Rgb
  }
}

export const greyOf = ([r, g, b]: Rgb) => 0.21 * r + 0.72 * g + 0.07 * b

/** Los tonos de los paquetes son muy vivos: se apagan un poco para casar con el terreno. */
export function calm(rgb: Rgb, keep = 0.68, light = 1.18): Rgb {
  const grey = greyOf(rgb)
  return rgb.map((c) => (grey + (c - grey) * keep) * light) as Rgb
}
