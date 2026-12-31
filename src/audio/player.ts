export const bands = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
const TARGET = -14

export interface Item { url: string; gain: number; start: number; end: number; live?: boolean }

interface Deck { audio: HTMLAudioElement; volume?: GainNode; item: Item | null }

/** Two decks that take turns, so one song can come in while the other goes out. */
export class Player {
  private context?: AudioContext
  private decks: Deck[] = []
  private turn = 0
  private eq: BiquadFilterNode[] = []
  private master?: GainNode
  private scope?: AnalyserNode
  private fading = 0
  private next: Item | null = null
  /** Streams that do not allow processing play as they come, without equalizer. */
  private plain = this.element(false)
  private usingPlain = false
  /** Where the song will begin when nothing has been loaded yet. */
  held = 0
  level = 1
  fade = 4
  even = true
  gains = bands.map(() => 0)
  onTime: () => void = () => {}
  onState: () => void = () => {}
  /** The next song has already begun to sound. */
  onMoved: () => void = () => {}
  onEnd: () => void = () => {}
  onError: (e: string) => void = () => {}

  private element(open: boolean) {
    const audio = new Audio()
    if (open) audio.crossOrigin = 'anonymous'
    audio.preload = 'auto'
    audio.addEventListener('timeupdate', () => { if (audio === this.now) this.tick() })
    for (const e of ['play', 'playing', 'pause', 'waiting', 'durationchange']) audio.addEventListener(e, () => { if (audio === this.now) this.onState() })
    audio.addEventListener('ended', () => { if (audio === this.now) this.finish() })
    audio.addEventListener('error', () => { if (audio === this.now && audio.src) this.failed(audio) })
    return audio
  }

  private wake() {
    if (this.context) return void this.context.resume()
    const c = (this.context = new AudioContext({ latencyHint: 'playback' }))
    this.master = c.createGain()
    this.eq = bands.map((f, i) => { const b = c.createBiquadFilter(); b.type = i === 0 ? 'lowshelf' : i === bands.length - 1 ? 'highshelf' : 'peaking'; b.frequency.value = f; b.Q.value = 1.2; b.gain.value = this.gains[i]; return b })
    const limit = c.createDynamicsCompressor()
    limit.threshold.value = -1.5; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.12
    this.scope = c.createAnalyser()
    this.scope.fftSize = 2048
    this.scope.smoothingTimeConstant = 0.82
    const chain = [this.master, ...this.eq, limit, this.scope, c.destination]
    chain.reduce((a, b) => { a.connect(b); return b })
    this.decks = [0, 1].map(() => { const audio = this.element(true); const volume = c.createGain(); c.createMediaElementSource(audio).connect(volume).connect(this.master!); return { audio, volume, item: null } })
    this.setVolume(this.level)
  }

  private get now(): HTMLAudioElement | undefined { return this.usingPlain ? this.plain : this.decks[this.turn]?.audio }
  get playing() { return !!this.now && !this.now.paused }
  get waiting() { return !!this.now && !this.now.paused && this.now.readyState < 3 }
  get loaded() { return !!this.now?.src }
  get at() { return this.loaded ? this.now!.currentTime : this.held }
  get length() { const d = this.now?.duration ?? 0; return Number.isFinite(d) ? d : 0 }

  private loudness(i: Item) { return this.even ? Math.min(2.5, 10 ** (Math.max(-12, Math.min(8, i.gain)) / 20)) : 1 }
  /** How much a song has to go up or down to sound like the rest. */
  static gainFor = (lufs: number | undefined) => (lufs === undefined ? 0 : TARGET - lufs)

  async play(item: Item, from = item.start) {
    this.wake()
    clearTimeout(this.fading)
    this.fading = 0
    this.next = null
    for (const d of this.decks) d.audio.pause()
    this.plain.pause()
    this.usingPlain = !!item.live
    if (item.live) this.plain.src = item.url
    else {
      const d = this.decks[this.turn]
      d.item = item
      if (d.audio.src !== item.url) d.audio.src = item.url
      d.volume!.gain.cancelScheduledValues(0)
      d.volume!.gain.value = this.loudness(item)
      d.audio.currentTime = from
    }
    await this.start()
  }

  private async start() { try { await this.now!.play() } catch (e) { if ((e as Error).name === 'NotAllowedError') this.onState(); else if ((e as Error).name !== 'AbortError' && !this.now!.error) this.onError((e as Error).message) } }

  private failed(audio: HTMLAudioElement) {
    const item = this.decks[this.turn]?.item
    // Some servers let their audio be heard but not processed: a second try without processing.
    if (audio !== this.plain && item && /^https:/.test(item.url)) { this.usingPlain = true; this.plain.src = item.url; this.plain.currentTime = audio.currentTime; void this.start(); return }
    this.onError(audio.error?.message ?? '')
  }

  /** Leaves the next song ready to come in. */
  prepare(item: Item | null) {
    if (this.usingPlain || !this.context) return
    this.next = item
    // While a song goes out, its deck is taken: the next one is loaded when it ends.
    if (item && !item.live && !this.fading) this.load(this.decks[1 - this.turn], item)
  }

  private load(d: Deck, item: Item) { d.item = item; if (d.audio.src !== item.url) d.audio.src = item.url; d.audio.currentTime = item.start }

  private tick() {
    this.onTime()
    const d = this.decks[this.turn]
    if (this.usingPlain || !d?.item || !this.next || this.next.live || this.fading || d.audio.paused) return
    const end = Math.min(d.item.end || Infinity, this.length || Infinity)
    const left = end - d.audio.currentTime
    const fade = Math.min(this.fade, (end - d.item.start) / 3)
    if (left <= Math.max(fade, 0.28)) this.cross(Math.max(0.03, Math.min(fade, left)))
  }

  private cross(seconds: number) {
    const [out, into] = [this.decks[this.turn], this.decks[1 - this.turn]]
    const item = this.next!
    clearTimeout(this.fading)
    if (into.item !== item) this.load(into, item)
    const t = this.context!.currentTime
    const curve = (up: boolean, top: number) => Float32Array.from({ length: 32 }, (_, i) => top * (up ? Math.sin((i / 31) * (Math.PI / 2)) : Math.cos((i / 31) * (Math.PI / 2))))
    out.volume!.gain.cancelScheduledValues(t)
    out.volume!.gain.setValueCurveAtTime(curve(false, this.loudness(out.item!)), t, seconds)
    into.volume!.gain.cancelScheduledValues(t)
    into.volume!.gain.setValueCurveAtTime(curve(true, this.loudness(item)), t, seconds)
    this.next = null
    this.turn = 1 - this.turn
    void into.audio.play().catch(e => this.onError((e as Error).message))
    this.fading = window.setTimeout(() => { out.audio.pause(); this.fading = 0; this.prepare(this.next); this.onState() }, seconds * 1000 + 60)
    this.onMoved()
  }

  private finish() { if (this.next && !this.next.live && !this.usingPlain) this.cross(0.03); else this.onEnd() }

  toggle() { if (!this.now || !this.loaded) return; if (this.now.paused) { void this.context?.resume(); void this.start() } else { this.now.pause(); for (const d of this.decks) d.audio.pause() } }
  pause() { if (this.playing) this.toggle() }
  seek(t: number) { if (!this.loaded) { this.held = Math.max(0, t); this.onTime() } else if (this.now && this.length) { this.now.currentTime = Math.max(0, Math.min(this.length - 0.1, t)); this.onTime() } }
  /** The ear hears in proportions, so the control is squared. */
  setVolume(v: number) { this.level = v; if (this.master) this.master.gain.value = v * v; this.plain.volume = v * v }
  setGain(i: number, db: number) { this.gains[i] = db; if (this.eq[i]) this.eq[i].gain.value = db }
  setEven(on: boolean) { this.even = on; const d = this.decks[this.turn]; if (d?.item && !this.fading) d.volume!.gain.value = this.loudness(d.item) }
  get processed() { return !this.usingPlain }

  /** What is sounding right now, by frequency. */
  read(into: Uint8Array<ArrayBuffer>) { if (this.scope && !this.usingPlain) this.scope.getByteFrequencyData(into); else into.fill(0) }
}
