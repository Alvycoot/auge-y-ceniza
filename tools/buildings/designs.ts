import type { CivId } from '../../src/sim/civs.ts'
import { egipcios } from './egyptians.ts'
import { romanos } from './romans.ts'
import type { Style } from './style.ts'
import { vikingos } from './vikings.ts'

/** Los edificios de cada civilización. */
export const STYLES: Record<CivId, Style> = { romanos, vikingos, egipcios }
