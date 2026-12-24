import type { Sound } from '../app/music.ts'
import { Scale } from './fields.tsx'

export function SoundSettings({ sound, onChange }: { sound: Sound; onChange(sound: Sound): void }) {
  return (
    <>
      <Scale label="Música" low="Nada" high="Fuerte" value={sound.musica} onChange={(musica) => onChange({ musica, silencio: false })} />
      <label className="interruptor">
        <input type="checkbox" checked={sound.silencio} onChange={(e) => onChange({ ...sound, silencio: e.target.checked })} />
        <span>
          Silencio
          <small>Calla el juego sin perder el volumen elegido</small>
        </span>
      </label>
    </>
  )
}
