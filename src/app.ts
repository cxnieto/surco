import { parseBlob } from 'music-metadata'
import { wish } from './ask'
import { measure, place } from './audio/listen'
import { flow, likeThis } from './audio/map'
import { Player, type Item } from './audio/player'
import type { Episode, Found, Station } from './sources'
import { all, copyOf, drop, forget, put, remember, setting, type List, type Song } from './store'
import { t } from './text'

export type View = 'map' | 'songs' | 'lists' | 'explore' | 'radio' | 'shows'
export interface Track { key: string; title: string; artist: string; seconds: number; cover?: Blob | string; song?: Song; found?: Found; station?: Station; episode?: Episode }

const AUDIO = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|webm)$/i
const PART = 1_600_000
let keys = 0

export const fromSong = (song: Song): Track => ({ key: `t${keys++}`, title: song.title, artist: song.artist, seconds: song.seconds, cover: song.cover, song })
export const fromFound = (found: Found): Track => ({ key: `t${keys++}`, title: found.title, artist: found.artist, seconds: found.seconds, cover: found.cover, found })
export const fromStation = (station: Station): Track => ({ key: `t${keys++}`, title: station.name, artist: station.country, seconds: 0, cover: station.icon, station })
export const fromEpisode = (episode: Episode): Track => ({ key: `t${keys++}`, title: episode.title, artist: episode.show, seconds: episode.seconds, cover: episode.art, episode })

export class App {
  songs: Song[] = []
  lists: List[] = []
  queue: Track[] = []
  at = -1
  why = ''
  repeat: 'off' | 'all' | 'one' = 'off'
  view: View = 'map'
  search = ''
  note: { text: string; bad?: boolean; id: number; act?: { label: string; do: () => void } } | null = null
  heard: [number, number] | null = null
  locked = false
  ready = false
  sleepAt = 0
  way: string[] = []
  /** Changes when the time of the song does, apart from the rest, so the whole page is not drawn again. */
  player = new Player()
  version = 0
  private listeners = new Set<() => void>()
  private clocks = new Set<() => void>()
  private urls = new Map<string, string>()
  private counted = ''
  private busy = false
  private sleeper = 0

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f) } }
  snapshot = () => this.version
  onClock = (f: () => void) => { this.clocks.add(f); return () => { this.clocks.delete(f) } }
  tell = () => { this.version++; for (const f of this.listeners) f() }
  say(text: string, bad = false, act?: { label: string; do: () => void }) { this.note = { text, bad, act, id: Date.now() }; this.tell() }
  get current() { return this.queue[this.at] }
  byId = (id: string) => this.songs.find(s => s.id === id)

  async start() {
    const p = this.player
    p.onTime = () => { for (const f of this.clocks) f(); this.count(); this.keepPlace() }
    p.onState = () => { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = p.playing ? 'playing' : 'paused'; this.tell() }
    p.onMoved = () => { if (this.repeat !== 'one') this.at = this.after(); this.announce(); void this.prepare(); this.tell() }
    p.onEnd = () => { const n = this.repeat === 'one' ? this.at : this.after(); if (n >= 0 && !this.current?.station) void this.jump(n); else this.tell() }
    p.onError = () => { const c = this.current; if (!c) return; this.say(t.cannotPlay(c.title), true); if (c.song && !c.song.broken) { this.change(c.song, { broken: true }) } }
    const media = navigator.mediaSession
    if (media) for (const [a, f] of [['play', () => p.toggle()], ['pause', () => p.toggle()], ['nexttrack', () => this.forward()], ['previoustrack', () => this.back()], ['seekto', (d: MediaSessionActionDetails) => p.seek(d.seekTime ?? 0)]] as const) try { media.setActionHandler(a, f as MediaSessionActionHandler) } catch { /* not supported */ }
    try {
      const [songs, lists, sound] = await Promise.all([all<Song>('songs'), all<List>('lists'), setting<{ gains: number[]; fade: number; even: boolean; level: number }>('sound')])
      this.songs = songs
      this.lists = lists
      if (sound) { sound.gains.forEach((g, i) => p.setGain(i, g)); p.fade = sound.fade; p.even = sound.even; p.setVolume(sound.level) }
      for (const s of songs) if (s.source.kind === 'file' && s.source.handle && (await (s.source.handle as any).queryPermission?.({ mode: 'read' })) === 'prompt') { this.locked = true; break }
    } catch (e) { console.error(e) }
    this.ready = true
    window.addEventListener('pagehide', () => { for (const id of this.gone) void forget(`file ${id}`) })
    this.tell()
    void this.listen()
  }

  keepSound() { const { gains, fade, even, level } = this.player; void remember('sound', { gains, fade, even, level }); this.tell() }

  async unlock() {
    const folder = await setting<FileSystemDirectoryHandle>('folder')
    const first = folder ?? (this.songs.find(s => s.source.kind === 'file' && s.source.handle)?.source as { handle: FileSystemFileHandle } | undefined)?.handle
    this.locked = (await (first as any)?.requestPermission?.({ mode: 'read' })) !== 'granted'
    this.tell()
    void this.listen()
  }

  // Adding music

  async addFolder() {
    const pick = (window as any).showDirectoryPicker as undefined | ((o: object) => Promise<FileSystemDirectoryHandle>)
    if (!pick) return false
    let folder: FileSystemDirectoryHandle
    try { folder = await pick({ id: 'music', startIn: 'music' }) } catch { return true }
    await remember('folder', folder)
    await this.addHandles([folder])
    return true
  }

  async addHandles(list: FileSystemHandle[]) {
    const files: { file: File; handle: FileSystemFileHandle }[] = []
    const walk = async (h: FileSystemHandle, deep: number): Promise<void> => {
      if (h.kind === 'file') { files.push({ file: await (h as FileSystemFileHandle).getFile(), handle: h as FileSystemFileHandle }); return }
      if (deep < 8) for await (const c of (h as any).values()) await walk(c, deep + 1)
    }
    for (const h of list) await walk(h, 0)
    await this.addFiles(files)
  }

  async addFiles(list: { file: File; handle?: FileSystemFileHandle }[]) {
    const audio = list.filter(f => AUDIO.test(f.file.name))
    const words = new Map(list.filter(f => /\.lrc$/i.test(f.file.name)).map(f => [f.file.name.replace(/\.lrc$/i, '').toLowerCase(), f.file]))
    for (const s of this.songs) { const file = s.source.kind === 'file' ? words.get(s.id.split('|')[0].replace(AUDIO, '').toLowerCase()) : undefined; if (file) this.change(s, { lyrics: await file.text() }) }
    if (!audio.length) return words.size ? undefined : this.say(t.noAudio, true)
    const known = new Set(this.songs.map(s => s.id))
    const fresh: Song[] = []
    for (const { file, handle } of audio) {
      const id = `${file.name}|${file.size}`
      if (known.has(id)) continue
      known.add(id)
      const tags = await parseBlob(file, { duration: false }).catch(() => null)
      const c = tags?.common
      const [, artist, title] = file.name.replace(AUDIO, '').match(/^(?:\d+[\s.-]+)?(.+?) - (.+)$/) ?? [, '', file.name.replace(AUDIO, '').replace(/^\d+[\s.-]+/, '')]
      const picture = c?.picture?.[0]
      const lyric = c?.lyrics?.[0]
      const lrc = words.get(file.name.replace(AUDIO, '').toLowerCase())
      if (!handle) await remember(`file ${id}`, file)
      fresh.push({
        id, title: c?.title || title!, artist: c?.artist || artist || '', album: c?.album ?? '', genre: c?.genres?.[0] ?? '', year: c?.year, track: c?.trackNumber, seconds: tags?.format.duration ?? 0,
        source: { kind: 'file', handle }, cover: picture && (await shrink(new Blob([picture.data as Uint8Array<ArrayBuffer>], { type: picture.format }))),
        lyrics: lrc ? await lrc.text() : lyric?.syncText?.length ? lyric.syncText.map(x => `[${stamp(x.timestamp ?? 0)}]${x.text}`).join('\n') : lyric?.text, added: Date.now(), plays: 0
      })
      if (fresh.length % 20 === 0) { this.heard = [fresh.length, audio.length]; this.tell() }
    }
    if (!fresh.length) return this.say(t.already)
    await this.keep(fresh)
  }

  async keep(fresh: Song[]) {
    this.songs = [...this.songs, ...fresh]
    this.say(t.addedNow(fresh.length))
    await put('songs', ...fresh)
    void navigator.storage?.persist?.()
    void this.listen()
  }

  has = (id: string) => this.songs.some(s => s.id === id)
  async save(list: Found[]) {
    const fresh = list.filter(f => !this.has(f.id)).map((f): Song => ({ ...f, added: Date.now(), plays: 0 }))
    if (fresh.length) await this.keep(fresh)
  }

  change(song: Song, patch: Partial<Song>) {
    const now = { ...(this.byId(song.id) ?? song), ...patch }
    this.songs = this.songs.map(s => (s.id === song.id ? now : s))
    this.queue = this.queue.map(q => (q.song?.id === song.id ? { ...q, song: now, title: now.title, artist: now.artist, cover: now.cover } : q))
    void put('songs', now)
    this.tell()
  }

  /** Copies of removed songs stay until the next start, so removing can be undone. */
  private gone: string[] = []
  async remove(song: Song) {
    const lists = this.lists
    this.songs = this.songs.filter(s => s.id !== song.id)
    this.lists = lists.map(l => ({ ...l, songs: l.songs.filter(x => x !== song.id) }))
    await drop('songs', song.id)
    this.gone.push(song.id)
    await put('lists', ...this.lists)
    this.say(t.removed, false, { label: t.undo, do: () => { this.gone = this.gone.filter(x => x !== song.id); this.songs = [...this.songs, song]; this.lists = lists; void put('songs', song); void put('lists', ...lists); this.note = null; this.tell() } })
  }

  /** Listens to every song that is not on the map yet, one after another. */
  async listen() {
    if (this.busy) return
    this.busy = true
    const todo = () => this.songs.filter(s => !s.sound && !s.broken && !(this.locked && s.source.kind === 'file' && s.source.handle))
    let count = 0
    const total = () => count + todo().length
    for (let s = todo()[0]; s; s = todo()[0]) {
      this.heard = [count + 1, total()]
      this.tell()
      try {
        const { seconds, ...sound } = await measure(await this.bytes(s), s.source.kind === 'link' ? s.seconds : undefined)
        this.change(s, { sound, seconds: seconds || s.seconds })
      } catch (e) { console.warn(s.title, e); this.change(s, { broken: true }) }
      count++
      if (count === 6 || count % 25 === 0) await this.arrange()
    }
    if (count || this.songs.some(s => s.sound && !s.spot)) await this.arrange()
    this.heard = null
    this.busy = false
    this.tell()
  }

  private async arrange() {
    const known = this.songs.filter(s => s.sound)
    if (!known.length) return
    const spots = await place(known.map(s => s.sound!.vector), known.map(s => s.spot ?? null))
    const at = new Map(known.map((s, i) => [s.id, spots[i]]))
    this.songs = this.songs.map(s => (at.has(s.id) ? { ...s, spot: at.get(s.id) } : s))
    await put('songs', ...this.songs.filter(s => at.has(s.id)))
    this.tell()
  }

  private async file(s: Song): Promise<Blob> {
    const b = s.source.kind === 'file' && s.source.handle ? await s.source.handle.getFile() : await copyOf(s.id)
    if (!b) throw new Error('missing file')
    return b
  }

  private async bytes(s: Song): Promise<ArrayBuffer> {
    if (s.source.kind === 'file') return (await this.file(s)).arrayBuffer()
    const stop = new AbortController()
    const r = await fetch(s.source.url, { signal: stop.signal })
    if (!r.ok) throw new Error(String(r.status))
    const parts: Uint8Array[] = []
    let size = 0
    const reader = r.body!.getReader()
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); size += value.length; if (size > PART) { stop.abort(); break } }
    const out = new Uint8Array(size)
    let at = 0
    for (const p of parts) { out.set(p, at); at += p.length }
    return out.buffer
  }

  // Playing

  private async item(q: Track): Promise<Item> {
    if (q.station) return { url: q.station.url, gain: 0, start: 0, end: 0, live: true }
    if (q.episode) return { url: q.episode.url, gain: 0, start: Number((() => { try { return localStorage.getItem(`place ${q.episode!.id}`) } catch { return 0 } })()) || 0, end: 0 }
    const s = q.song
    const source = (s ?? q.found!).source
    let url = source.kind === 'link' ? source.url : this.urls.get(s!.id)
    if (!url && source.kind === 'file') {
      url = URL.createObjectURL(await this.file(s!))
      this.urls.set(s!.id, url)
      if (this.urls.size > 12) { const [id, old] = this.urls.entries().next().value!; if (id !== s!.id && id !== this.current?.song?.id) { URL.revokeObjectURL(old); this.urls.delete(id) } }
    }
    return { url: url!, gain: Player.gainFor(s?.sound?.loudness), start: s?.sound?.start ?? 0, end: s?.sound?.end ?? 0 }
  }

  async play(list: Track[], at = 0, why = '', way: string[] = []) {
    if (!list.length) return
    this.queue = list
    this.why = why
    this.way = way
    await this.jump(at)
  }

  async jump(i: number) {
    this.at = i
    const q = this.current
    if (!q) return
    this.tell()
    try { await this.player.play(await this.item(q)); this.announce(); await this.prepare() } catch (e) {
      if ((e as Error).name === 'NotAllowedError') { this.locked = true; this.tell() } else this.say(t.cannotPlay(q.title), true)
    }
  }

  private after() { return this.at + 1 < this.queue.length ? this.at + 1 : this.repeat === 'all' ? 0 : -1 }
  private async prepare() { const n = this.repeat === 'one' ? this.at : this.after(); const q = this.queue[n]; const key = this.current?.key; try { const item = q && !q.station && !q.episode ? await this.item(q) : null; if (this.current?.key === key) this.player.prepare(item) } catch { this.player.prepare(null) } }
  forward() { const n = this.after(); if (n >= 0) void this.jump(n) }
  back() { if (this.player.at > 4 || this.at < 1) this.player.seek(this.current?.song?.sound?.start ?? 0); else void this.jump(this.at - 1) }
  cycle() { this.repeat = this.repeat === 'off' ? 'all' : this.repeat === 'all' ? 'one' : 'off'; void this.prepare(); this.tell() }
  mix() { const rest = this.queue.slice(this.at + 1); for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]] } this.queue = [...this.queue.slice(0, this.at + 1), ...rest]; this.way = []; void this.prepare(); this.tell() }
  enqueue(q: Track, next = false) { if (!this.queue.length) return void this.play([q]); const at = next ? this.at + 1 : this.queue.length; this.queue = [...this.queue.slice(0, at), q, ...this.queue.slice(at)]; void this.prepare(); this.tell() }
  unqueue(i: number) { if (i === this.at) return; this.queue = this.queue.filter((_, k) => k !== i); if (i < this.at) this.at--; void this.prepare(); this.tell() }
  shift(from: number, to: number) { const q = [...this.queue]; const key = this.current?.key; q.splice(to, 0, ...q.splice(from, 1)); this.queue = q; this.at = q.findIndex(x => x.key === key); void this.prepare(); this.tell() }

  similar(song: Song) {
    const known = this.songs.filter(s => s.sound)
    const i = known.findIndex(s => s.id === song.id)
    const list = i < 0 ? [song] : [song, ...likeThis(known.map(s => s.sound!.vector), i).slice(0, 40).map(k => known[k])]
    void this.play(list.map(fromSong), 0, t.why.like(song.title))
  }

  /** Answers a written wish. Says so when there is nothing like it. */
  ask(words: string) {
    const w = wish(words, this.songs, t.why)
    if (w.songs.length) { void this.play(w.songs.map(fromSong), 0, w.why.join(', '), w.songs.map(s => s.id)); this.note = null; return }
    this.say(t.nothing, false, w.online ? { label: t.lookOnline, do: () => { this.search = w.online!; this.view = 'explore'; this.note = null; this.tell() } } : undefined)
  }

  private count() {
    const q = this.current
    if (!q?.song || this.counted === q.key || this.player.at < Math.min(30, q.seconds / 2)) return
    this.counted = q.key
    this.change(q.song, { plays: (this.byId(q.song.id)?.plays ?? 0) + 1, last: Date.now() })
  }

  private placed = 0
  private keepPlace() {
    const e = this.current?.episode
    if (!e || Math.abs(this.player.at - this.placed) < 5) return
    this.placed = this.player.at
    try { localStorage.setItem(`place ${e.id}`, String(this.player.length - this.player.at < 30 ? 0 : Math.floor(this.player.at))) } catch { /* full */ }
  }

  private announce() {
    const q = this.current
    if (!q || !('mediaSession' in navigator)) return
    navigator.mediaSession.metadata = new MediaMetadata({ title: q.title, artist: q.artist, album: q.song?.album ?? '', artwork: typeof q.cover === 'string' && q.cover ? [{ src: q.cover }] : [] })
    document.title = `${q.title}${q.artist ? `, ${q.artist}` : ''}`
  }

  sleep(minutes: number) {
    clearTimeout(this.sleeper)
    this.sleepAt = minutes ? Date.now() + minutes * 60_000 : 0
    if (minutes) this.sleeper = window.setTimeout(() => { this.player.pause(); this.sleepAt = 0; this.tell() }, minutes * 60_000)
    this.tell()
  }

  // Playlists

  saveList(name: string, ids: string[]) { const l = { id: crypto.randomUUID(), name, songs: [...new Set(ids)] }; this.lists = [...this.lists, l]; void put('lists', l); this.say(t.listSaved(name)); return l }
  editList(id: string, patch: Partial<List>) { this.lists = this.lists.map(l => (l.id === id ? { ...l, ...patch } : l)); void put('lists', this.lists.find(l => l.id === id)!); this.tell() }
  dropList(id: string) { this.lists = this.lists.filter(l => l.id !== id); void drop('lists', id); this.tell() }
  smooth(id: string) {
    const l = this.lists.find(x => x.id === id)!
    const known = l.songs.map(this.byId).filter((s): s is Song => !!s?.sound)
    const order = flow(known.map(s => s.sound!.vector)).map(i => known[i].id)
    this.editList(id, { songs: [...order, ...l.songs.filter(x => !order.includes(x))] })
  }
}

const stamp = (ms: number) => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${((ms % 60000) / 1000).toFixed(2).padStart(5, '0')}`

async function shrink(b: Blob): Promise<Blob | undefined> {
  try {
    const i = await createImageBitmap(b)
    const k = Math.min(1, 480 / Math.max(i.width, i.height))
    const c = new OffscreenCanvas(Math.round(i.width * k), Math.round(i.height * k))
    c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height)
    i.close()
    return await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
  } catch { return undefined }
}

/** Lines of an .lrc file with their second, or plain text without times. */
export function readLyrics(text: string): { at: number | null; line: string }[] {
  const out: { at: number | null; line: string }[] = []
  for (const row of text.split(/\r?\n/)) {
    const marks = [...row.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)]
    const line = row.replace(/\[[^\]]*\]/g, '').trim()
    if (marks.length) for (const m of marks) out.push({ at: Number(m[1]) * 60 + Number(m[2].replace(':', '.')), line })
    else if (line) out.push({ at: null, line })
  }
  return out.some(l => l.at !== null) ? out.filter(l => l.at !== null).sort((a, b) => a.at! - b.at!) : out
}
