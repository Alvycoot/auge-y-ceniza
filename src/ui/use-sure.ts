import { useEffect, useState } from 'react'

/** Para lo que no se puede deshacer: se pregunta antes, y la pregunta se retira sola a los pocos segundos. */
export function useSure(): [asking: boolean, ask: () => void] {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const timer = setTimeout(() => setAsking(false), 4000)
    return () => clearTimeout(timer)
  }, [asking])
  return [asking, () => setAsking(true)]
}
