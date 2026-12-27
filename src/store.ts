import type { Sound } from './audio/features'
import type { Spot } from './audio/map'

export type Source = { kind: 'file'; handle?: FileSystemFileHandle } | { kind: 'link'; url: string; page: string; site: 'Audius' | 'Jamendo' | 'Internet Archive' | 'Surco'; license?: string }
export interface Song {
  id: string
  title: string
  artist: string
  album: string
  genre: string
  year?: number
  track?: number
  seconds: number
  source: Source
  cover?: Blob | string
  lyrics?: string
  sound?: Sound
  spot?: Spot
  added: number
  plays: number
  last?: number
  liked?: boolean
  broken?: boolean
}
export interface List { id: string; name: string; songs: string[] }

let db: Promise<IDBDatabase> | undefined
const open = () => (db ??= new Promise((ok, no) => {
  const r = indexedDB.open('surco', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('songs', { keyPath: 'id' }); r.result.createObjectStore('lists', { keyPath: 'id' }); r.result.createObjectStore('settings') }
  r.onsuccess = () => ok(r.result)
  r.onerror = () => no(r.error)
}))
const asked = <T,>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const done = (tx: IDBTransaction) => new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error) })

export const all = async <T,>(store: 'songs' | 'lists') => asked((await open()).transaction(store).objectStore(store).getAll() as IDBRequest<T[]>)
export async function put(store: 'songs' | 'lists', ...values: object[]) { const tx = (await open()).transaction(store, 'readwrite'); for (const v of values) tx.objectStore(store).put(v); await done(tx) }
export async function drop(store: 'songs' | 'lists', id: string) { const tx = (await open()).transaction(store, 'readwrite'); tx.objectStore(store).delete(id); await done(tx) }
/** Files that came without a folder to go back to are copied here, apart from what is written often. */
export const copyOf = (id: string) => setting<Blob>(`file ${id}`)
export const forget = async (key: string) => { const tx = (await open()).transaction('settings', 'readwrite'); tx.objectStore('settings').delete(key); await done(tx) }
export const setting = async <T,>(key: string) => asked((await open()).transaction('settings').objectStore('settings').get(key) as IDBRequest<T | undefined>)
export async function remember(key: string, value: unknown) { const tx = (await open()).transaction('settings', 'readwrite'); tx.objectStore('settings').put(value, key); await done(tx) }
