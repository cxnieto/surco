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
  tell = () => { this.version++; this.keepQueue(); for (const f of this.listeners) f() }
  say(text: string, bad = false, act?: { label: string; do: () => void }) { this.note = { text, bad, act, id: Date.now() }; this.tell() }
  get current() { return this.queue[this.at] }
  byId = (id: string) => this.songs.find(s => s.id === id)

  async start() {
    const p = this.player
    p.onTime = () => { for (const f of this.clocks) f(); if (p.playing && p.at > 0) this.stumbles = 0; this.count(); this.keepPlace() }
    p.onState = () => { if ('mediaSession' in navigator) navigator.mediaSession.playbackState = p.playing ? 'playing' : 'paused'; this.tell() }
    p.onMoved = () => { if (this.repeat !== 'one') this.at = this.after(); this.announce(); void this.prepare(); this.tell() }
    p.onEnd = () => { const n = this.repeat === 'one' ? this.at : this.after(); if (n >= 0 && !this.current?.station) void this.jump(n); else this.tell() }
    p.onError = () => { const c = this.current; if (!c) return; if (c.song?.source.kind === 'file' && !c.song.broken) this.change(c.song, { broken: true }); this.stumble(c) }
    const media = navigator.mediaSession
    if (media) for (const [a, f] of [['play', () => { if (!p.playing) this.toggle() }], ['pause', () => p.pause()], ['nexttrack', () => this.forward()], ['previoustrack', () => this.back()], ['seekforward', (d: MediaSessionActionDetails) => p.seek(p.at + (d.seekOffset ?? 10))], ['seekbackward', (d: MediaSessionActionDetails) => p.seek(p.at - (d.seekOffset ?? 10))], ['seekto', (d: MediaSessionActionDetails) => p.seek(d.seekTime ?? 0)]] as const) try { media.setActionHandler(a, f as MediaSessionActionHandler) } catch { /* not supported */ }
    try {
      const [songs, lists, sound] = await Promise.all([all<Song>('songs'), all<List>('lists'), setting<{ gains: number[]; fade: number; even: boolean; level: number }>('sound')])
      // A song from the internet that failed once may have been offline that day.
      this.songs = songs.map(s => (s.broken && s.source.kind === 'link' ? { ...s, broken: false } : s))
      this.lists = lists
      if (sound) { sound.gains.forEach((g, i) => p.setGain(i, g)); p.fade = sound.fade; p.even = sound.even; p.setVolume(sound.level) }
      for (const s of songs) if (s.source.kind === 'file' && s.source.handle && (await (s.source.handle as any).queryPermission?.({ mode: 'read' })) === 'prompt') { this.locked = true; break }
      await this.comeBack()
    } catch (e) { console.error(e) }
    this.ready = true
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.keepSpot() })
    window.addEventListener('pagehide', () => { this.keepSpot(); for (const id of this.gone) void forget(`file ${id}`) })
    this.tell()
    void this.listen()
    if (!this.locked) void this.look()
  }

  /** What was in the queue the last time, waiting where it stopped. */
  private async comeBack() {
    const was = await setting<{ queue: (Omit<Track, 'key' | 'song'> & { id?: string })[]; at: number; why: string; repeat: App['repeat'] }>('queue')
    if (!was || this.queue.length) return
    const kept = was.queue.map(({ id, ...q }) => (id ? this.byId(id) : q))
    const now = kept[was.at]
    const list = kept.filter(q => !!q)
    this.queue = list.map(q => ('source' in q ? fromSong(q) : { ...(q as Track), key: `t${keys++}` }))
    this.at = this.queue.length ? Math.max(0, now ? list.indexOf(now) : 0) : -1
    this.why = was.why
    this.repeat = was.repeat
    if (now) try { this.player.held = Number(localStorage.getItem('spot')) || 0 } catch { /* begins at the start */ }
  }
  private keepSpot() { try { localStorage.setItem('spot', String(Math.floor(this.player.at))) } catch { /* full */ } }
  private written: unknown[] = []
  private writer = 0
  /** Writes the queue down after it changes, once it has been still for a moment. */
  private keepQueue() {
    const now = [this.queue, this.at, this.repeat]
    if (!this.ready || now.every((x, i) => x === this.written[i])) return
    this.written = now
    clearTimeout(this.writer)
    this.writer = window.setTimeout(() => void remember('queue', { queue: this.queue.map(({ key: _, song, ...q }) => (song ? { id: song.id } : q)), at: this.at, why: this.why, repeat: this.repeat }).catch(console.error), 400)
  }

  toggle() { if (this.player.loaded || !this.current) this.player.toggle(); else void this.jump(this.at, this.player.held) }

  private stumbles = 0
  /** Says that a song cannot be played and goes on, but not through a whole list that fails. */
  private stumble(q: Track) {
    this.say(t.cannotPlay(q.title), true)
    const n = this.after()
    if (!q.station && n >= 0 && n !== this.at && ++this.stumbles < 4) void this.jump(n)
  }

  keepSound() { const { gains, fade, even, level } = this.player; void remember('sound', { gains, fade, even, level }); this.tell() }

  async unlock() {
    const folders = await this.folders()
    for (const f of folders.slice(1)) await (f as any).requestPermission?.({ mode: 'read' })
    const first = folders[0] ?? (this.songs.find(s => s.source.kind === 'file' && s.source.handle)?.source as { handle: FileSystemFileHandle } | undefined)?.handle
    this.locked = (await (first as any)?.requestPermission?.({ mode: 'read' })) !== 'granted'
    this.tell()
    void this.listen()
    void this.look()
  }

  // Adding music

  private async folders() {
    const one = await setting<FileSystemDirectoryHandle>('folder')
    return (await setting<FileSystemDirectoryHandle[]>('folders')) ?? (one ? [one] : [])
  }

  /** Picks up what was put in the folders since the last time. */
  private async look() {
    try {
      const open: FileSystemDirectoryHandle[] = []
      for (const f of await this.folders()) if ((await (f as any).queryPermission?.({ mode: 'read' }) ?? 'granted') === 'granted') open.push(f)
      if (open.length) await this.addHandles(open, true)
    } catch (e) { console.warn(e) }
  }

  async addFolder() {
    const pick = (window as any).showDirectoryPicker as undefined | ((o: object) => Promise<FileSystemDirectoryHandle>)
    if (!pick) return false
    let folder: FileSystemDirectoryHandle
    try { folder = await pick({ id: 'music', startIn: 'music' }) } catch { return true }
    const known = await this.folders()
    if (!(await Promise.all(known.map(f => f.isSameEntry(folder)))).includes(true)) await remember('folders', [...known, folder])
    await this.addHandles([folder])
    return true
  }

  async addHandles(list: FileSystemHandle[], quiet = false) {
    const files: { file: File; handle: FileSystemFileHandle }[] = []
    const walk = async (h: FileSystemHandle, deep: number): Promise<void> => {
      if (h.kind === 'file') { if (!quiet || AUDIO.test(h.name) || /\.lrc$/i.test(h.name)) files.push({ file: await (h as FileSystemFileHandle).getFile(), handle: h as FileSystemFileHandle }); return }
      if (deep < 8) for await (const c of (h as any).values()) await walk(c, deep + 1)
    }
    // One folder that is no longer there does not stop the others.
    for (const h of list) await walk(h, 0).catch(e => { if (!quiet) throw e; console.warn(h.name, e) })
    await this.addFiles(files, quiet)
  }

  /** `quiet` is for what the app finds by itself: it leaves out what was removed and says nothing when there is nothing new. */
  async addFiles(list: { file: File; handle?: FileSystemFileHandle }[], quiet = false) {
    const removed = new Set(await setting<string[]>('removed'))
    if (quiet) {
      list = list.filter(f => !removed.has(`${f.file.name}|${f.file.size}`))
      if (!list.some(f => AUDIO.test(f.file.name) && !this.has(`${f.file.name}|${f.file.size}`))) return
    } else if (list.some(f => removed.delete(`${f.file.name}|${f.file.size}`))) await remember('removed', [...removed])
    const audio = list.filter(f => AUDIO.test(f.file.name))
    const words = new Map(list.filter(f => /\.lrc$/i.test(f.file.name)).map(f => [f.file.name.replace(/\.lrc$/i, '').toLowerCase(), f.file]))
    if (!quiet) for (const s of this.songs) { const file = s.source.kind === 'file' ? words.get(s.id.split('|')[0].replace(AUDIO, '').toLowerCase()) : undefined; if (file) this.change(s, { lyrics: await file.text() }) }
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
    if (!fresh.length) return quiet ? undefined : this.say(t.already)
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
    // It may have been removed while it was being listened to.
    if (this.has(song.id)) void put('songs', now)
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
    const away = async (yes: boolean) => { const ids = (await setting<string[]>('removed') ?? []).filter(x => x !== song.id); await remember('removed', yes ? [...ids, song.id] : ids) }
    if (song.source.kind === 'file') await away(true)
    await put('lists', ...this.lists)
    this.say(t.removed, false, { label: t.undo, do: () => { this.gone = this.gone.filter(x => x !== song.id); void away(false); this.songs = [...this.songs, song]; this.lists = lists; void put('songs', song); void put('lists', ...lists); this.note = null; this.tell() } })
  }

  /** Listens to every song that is not on the map yet, one after another. */
  async listen() {
    if (this.busy) return
    this.busy = true
    // What cannot be read now, for lack of internet or a disk that is not connected, is tried again the next time.
    const later = new Set<string>()
    const todo = () => this.songs.filter(s => !s.sound && !s.broken && !later.has(s.id) && !(this.locked && s.source.kind === 'file' && s.source.handle))
    let count = 0
    const total = () => count + todo().length
    for (let s = todo()[0]; s; s = todo()[0]) {
      this.heard = [count + 1, total()]
      this.tell()
      const bytes = await this.bytes(s).catch(e => { console.warn(s.title, e) })
      if (!bytes) later.add(s.id)
      else try {
        const { seconds, ...sound } = await measure(bytes, s.source.kind === 'link' ? s.seconds : undefined)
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
    if (source.kind === 'file') {
      url ??= URL.createObjectURL(await this.file(s!))
      // The ones used last go to the end, so the oldest is the first.
      this.urls.delete(s!.id)
      this.urls.set(s!.id, url)
      const old = this.urls.size > 12 && [...this.urls.keys()].find(id => id !== this.current?.song?.id)
      if (old) { URL.revokeObjectURL(this.urls.get(old)!); this.urls.delete(old) }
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

  async jump(i: number, from?: number) {
    this.at = i
    this.player.held = from ?? 0
    const q = this.current
    if (!q) return
    this.tell()
    try {
      const item = await this.item(q)
      // Another song was chosen while this one was being opened.
      if (this.current?.key !== q.key) return
      await this.player.play(item, from || undefined)
      this.announce()
      await this.prepare()
    } catch (e) {
      if ((e as Error).name === 'NotAllowedError') { this.locked = true; this.tell() } else this.stumble(q)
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

  private art = ''
  private announce() {
    const q = this.current
    if (!q || !('mediaSession' in navigator)) return
    if (this.art) URL.revokeObjectURL(this.art)
    this.art = q.cover instanceof Blob ? URL.createObjectURL(q.cover) : ''
    const src = this.art || (q.cover as string | undefined)
    navigator.mediaSession.metadata = new MediaMetadata({ title: q.title, artist: q.artist, album: q.song?.album ?? '', artwork: src ? [{ src }] : [] })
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
