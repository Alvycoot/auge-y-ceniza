import { ACTION_NAMES, type Action, type KeyMap } from '../app/keys.ts'
import { Key } from './Key.tsx'

/** Un texto de la campaña. Las teclas que nombra, como `{base}`, son las que tenga puestas quien juega. */
export function Phrase({ text, keys }: { text: string; keys: KeyMap }) {
  return (
    <span className="frase">
      {text.split(/\{(\w+)\}/).map((part, k) => {
        if (k % 2 === 0) return part
        const action = part as Action
        // Si la acción se ha quedado sin tecla, se dice al menos cómo se llama en los ajustes.
        return keys[action][0] ? <Key key={k} code={keys[action][0]} /> : <em key={k}>«{ACTION_NAMES[action]}»</em>
      })}
    </span>
  )
}
