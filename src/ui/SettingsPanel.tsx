import { useState } from 'react'
import type { KeyMap } from '../app/keys.ts'
import type { Sound } from '../app/music.ts'
import type { Quality } from '../render/quality.ts'
import { Tabs } from './fields.tsx'
import { GraphicsSettings } from './GraphicsSettings.tsx'
import { KeysSettings } from './KeysSettings.tsx'
import { SoundSettings } from './SoundSettings.tsx'

/** Los ajustes de quien juega, y cómo se cambian. */
export interface Preferences {
  quality: Quality
  keys: KeyMap
  sound: Sound
  onQuality(quality: Quality): void
  onKeys(keys: KeyMap): void
  onSound(sound: Sound): void
}

const TABS = [['graficos', 'Gráficos'], ['sonido', 'Sonido'], ['controles', 'Controles']] as const

/** Los ajustes, los mismos en el menú principal, en el de pausa y durante la partida. */
export function SettingsPanel({ quality, keys, sound, onQuality, onKeys, onSound }: Preferences) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('graficos')
  return (
    <div className="preferencias">
      <Tabs label="Ajustes" value={tab} options={TABS} onChange={(next) => setTab(next)} />
      <div className={`apartado ${tab}`} role="tabpanel" aria-labelledby={`pestana-${tab}`}>
        {tab === 'graficos' && <GraphicsSettings quality={quality} onChange={onQuality} />}
        {tab === 'sonido' && <SoundSettings sound={sound} onChange={onSound} />}
        {tab === 'controles' && <KeysSettings keys={keys} onChange={onKeys} />}
      </div>
    </div>
  )
}
