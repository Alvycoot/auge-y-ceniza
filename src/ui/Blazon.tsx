import type { CSSProperties } from 'react'
import type { Side } from '../app/sides.ts'

/** Los dos colores de un bando en un redondel. */
export const Blazon = ({ side }: { side: Side }) => <i className="blason" style={{ '--principal': side.primary, '--secundario': side.secondary } as CSSProperties} />
