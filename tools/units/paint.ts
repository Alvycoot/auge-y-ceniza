/**
 * Quién pone el color de cada pieza. Se guarda en la máscara de los vértices,
 * dividido entre 8, y lo lee el material de las unidades.
 */
export const KIND = { own: 0, primary: 1, secondary: 2, coat: 3, metal: 4 } as const
export const mask = (kind: keyof typeof KIND) => KIND[kind] / 8
