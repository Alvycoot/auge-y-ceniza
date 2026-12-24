import juego from '../data/juego.json'
import type { Card, SavedGame, Shelf } from './saves.ts'

/** El almacén lleva la clave de esta edición: en GitHub Pages comparten sitio todas las páginas de una misma cuenta. */
const NAME = juego.clave
const CARDS = 'fichas'
const GAMES = 'partidas'

const answer = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** Se cumple cuando todo está escrito. Si algo falla, no se escribe nada y sigue lo que hubiera. */
const written = (task: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    // Sin esperar a que el navegador cierre la escritura por su cuenta: la página puede estar cerrándose.
    task.commit()
    task.oncomplete = () => resolve()
    task.onabort = () => reject(task.error)
  })

/** Pide al navegador que no borre las partidas cuando le falte sitio. Alguno se lo pregunta a quien juega: solo se pide al guardar a mano. */
export function askToKeep(): void {
  navigator.storage?.persist?.().catch(() => {})
}

/**
 * Las partidas guardadas en el navegador, en IndexedDB. Las fichas van aparte de las
 * partidas, que ocupan mucho más, para poder enseñar la lista sin leerlas.
 */
export class Disk implements Shelf {
  private opening: Promise<IDBDatabase> | null = null

  private open(): Promise<IDBDatabase> {
    this.opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(NAME, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore(CARDS, { keyPath: 'id' })
        request.result.createObjectStore(GAMES)
      }
      request.onsuccess = () => {
        const db = request.result
        const forget = () => (this.opening = null)
        db.onclose = forget
        // En otra pestaña se ha abierto una versión más nueva del juego, que necesita cambiar el almacén.
        db.onversionchange = () => {
          db.close()
          forget()
        }
        resolve(db)
      }
      request.onerror = () => reject(request.error)
    }).catch((error: unknown) => {
      this.opening = null
      throw error
    })
    return this.opening
  }

  async list(): Promise<Card[]> {
    const db = await this.open()
    return answer(db.transaction(CARDS).objectStore(CARDS).getAll() as IDBRequest<Card[]>)
  }

  async read(id: string): Promise<SavedGame | undefined> {
    const db = await this.open()
    return answer(db.transaction(GAMES).objectStore(GAMES).get(id) as IDBRequest<SavedGame | undefined>)
  }

  async write(card: Card, game: SavedGame): Promise<void> {
    const db = await this.open()
    const task = db.transaction([CARDS, GAMES], 'readwrite')
    try {
      task.objectStore(GAMES).put(game, card.id)
      task.objectStore(CARDS).put(card)
    } catch (error) {
      // Algo no se deja copiar: que no quede escrita media partida.
      task.abort()
      throw error
    }
    return written(task)
  }

  async remove(ids: readonly string[]): Promise<void> {
    const db = await this.open()
    const task = db.transaction([CARDS, GAMES], 'readwrite')
    for (const id of ids) {
      task.objectStore(CARDS).delete(id)
      task.objectStore(GAMES).delete(id)
    }
    return written(task)
  }
}
