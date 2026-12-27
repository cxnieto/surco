/** What a song sounds like, measured from its samples. Everything here runs on the device. */

export const RATE = 22050
const N = 2048
const HOP = 512
const MELS = 40
const COEFFS = 13

export interface Sound {
  bpm: number
  /** Loudness in LUFS, to play every song at the same volume. */
  loudness: number
  /** From 0, very calm, to 1, very intense. */
  intensity: number
  /** Numbers that place the song on the map. */
  vector: number[]
  /** Highest point of each piece of the song, from 0 to 1. */
  peaks: number[]
  /** Seconds of silence at the start, and where the music ends. */
  start: number
  end: number
}

const window_ = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
const cos = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / N))
const sin = Float32Array.from({ length: N / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / N))
const flip = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 1; b < N; b <<= 1) { r = (r << 1) | (i & 1); i >>= 1 } return r })

/** Power of each frequency in one piece of audio. */
export function spectrum(x: Float32Array, at: number, out: Float32Array, re: Float32Array, im: Float32Array) {
  for (let i = 0; i < N; i++) { const j = flip[i]; re[i] = (x[at + j] ?? 0) * window_[j]; im[i] = 0 }
  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1, step = N / size
    for (let i = 0; i < N; i += size) for (let k = 0; k < half; k++) {
      const c = cos[k * step], s = sin[k * step], a = i + k, b = a + half
      const tr = re[b] * c + im[b] * s, ti = im[b] * c - re[b] * s
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti
    }
  }
  for (let i = 0; i <= N / 2; i++) out[i] = re[i] * re[i] + im[i] * im[i]
}

const mel = (f: number) => 2595 * Math.log10(1 + f / 700)
const hz = (m: number) => 700 * (10 ** (m / 2595) - 1)
const bank = (() => {
  const edges = Array.from({ length: MELS + 2 }, (_, i) => (hz(mel(30) + ((mel(10000) - mel(30)) * i) / (MELS + 1)) * N) / RATE)
  return Array.from({ length: MELS }, (_, m) => {
    const [a, b, c] = edges.slice(m, m + 3)
    const list: [number, number][] = []
    for (let i = Math.floor(a); i <= Math.ceil(c); i++) { const w = Math.max(0, Math.min((i - a) / (b - a), (c - i) / (c - b))); if (w > 0) list.push([i, w]) }
    return list
  })
})()

/** Loudness as ITU-R BS.1770 defines it, with its two filters and its two gates. */
export function loudness(x: Float32Array, rate = RATE) {
  const filter = (b: number[], a: number[], from: Float32Array) => {
    const y = new Float32Array(from.length)
    let [x1, x2, y1, y2] = [0, 0, 0, 0]
    for (let i = 0; i < from.length; i++) { const v = b[0] * from[i] + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2; x2 = x1; x1 = from[i]; y2 = y1; y1 = v; y[i] = v }
    return y
  }
  const shelf = () => {
    const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196
    const K = Math.tan((Math.PI * f0) / rate), Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + K / Q + K * K
    return [[(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0], [1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]]
  }
  const pass = () => { const K = Math.tan((Math.PI * 38.13547087602444) / rate), Q = 0.5003270373238773, a0 = 1 + K / Q + K * K; return [[1, -2, 1], [1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]] }
  const [s, p] = [shelf(), pass()]
  const y = filter(p[0], p[1], filter(s[0], s[1], x))
  const size = Math.round(rate * 0.4), step = Math.round(rate * 0.1)
  const blocks: number[] = []
  for (let at = 0; at + size <= y.length; at += step) { let e = 0; for (let i = at; i < at + size; i++) e += y[i] * y[i]; blocks.push(e / size) }
  const db = (e: number) => -0.691 + 10 * Math.log10(e || 1e-12)
  const average = (l: number[]) => l.reduce((a, b) => a + b, 0) / (l.length || 1)
  const loud = blocks.filter(e => db(e) > -70)
  const gate = db(average(loud)) - 10
  return loud.length ? db(average(loud.filter(e => db(e) > gate))) : -70
}

/** The pulse that repeats best. Slow and fast readings of the same song are told apart by how common they are. */
export function tempoOf(onset: Float32Array, rate = RATE / HOP) {
  const n = onset.length
  const mean = onset.reduce((a, b) => a + b, 0) / n
  const x = onset.map(v => v - mean)
  const most = Math.min(n - 1, Math.ceil((60 / 50) * rate * 4) + 2)
  const auto = new Float32Array(most + 1)
  for (let lag = 1; lag <= most; lag++) { let s = 0; for (let i = lag; i < n; i++) s += x[i] * x[i - lag]; auto[lag] = s / (n - lag) }
  const at = (lag: number) => { const i = Math.floor(lag), f = lag - i; return i + 1 > most ? 0 : auto[i] * (1 - f) + auto[i + 1] * f }
  let [best, top] = [120, -Infinity]
  for (let bpm = 60; bpm <= 200; bpm += 0.25) {
    const lag = (60 / bpm) * rate
    const score = (at(lag) + 0.8 * at(lag * 2) + 0.6 * at(lag * 4) + 0.4 * at(lag * 3)) * Math.exp(-0.5 * (Math.log2(bpm / 118) / 0.75) ** 2)
    if (score > top) { top = score; best = bpm }
  }
  return Math.round(best)
}

export function analyze(x: Float32Array, full = x.length / RATE): Sound {
  const frames = Math.max(1, Math.floor((x.length - N) / HOP) + 1)
  const re = new Float32Array(N), im = new Float32Array(N), power = new Float32Array(N / 2 + 1)
  const onset = new Float32Array(frames)
  const sums = new Float64Array(COEFFS), squares = new Float64Array(COEFFS)
  let last = new Float32Array(MELS)
  let [bright, flat, heard] = [0, 0, 0]
  for (let t = 0; t < frames; t++) {
    spectrum(x, t * HOP, power, re, im)
    const now = new Float32Array(MELS)
    let rise = 0
    for (let m = 0; m < MELS; m++) {
      let e = 0
      for (const [i, w] of bank[m]) e += power[i] * w
      now[m] = Math.log(1e-3 + e)
      if (t) rise += Math.max(0, now[m] - last[m])
    }
    onset[t] = rise / MELS
    last = now
    let [sum, weighted, logs] = [0, 0, 0]
    for (let i = 1; i <= N / 2; i++) { sum += power[i]; weighted += power[i] * i; logs += Math.log(power[i] + 1e-9) }
    if (sum < 1e-2) continue
    heard++
    bright += Math.log2(((weighted / sum) * RATE) / N + 50)
    flat += Math.exp(logs / (N / 2)) / (sum / (N / 2))
    for (let c = 0; c < COEFFS; c++) { let v = 0; for (let m = 0; m < MELS; m++) v += now[m] * Math.cos((Math.PI * c * (m + 0.5)) / MELS); v /= MELS; sums[c] += v; squares[c] += v * v }
  }
  heard ||= 1
  const mean = Array.from(sums, v => v / heard)
  const spread = Array.from(squares, (v, i) => Math.sqrt(Math.max(0, v / heard - mean[i] ** 2)))
  const bpm = tempoOf(onset)
  const lufs = loudness(x)
  const hits = onset.reduce((a, b) => a + b, 0) / frames
  const light = bright / heard
  const noise = flat / heard
  const squash = (v: number, mid: number, wide: number) => 1 / (1 + Math.exp(-(v - mid) / wide))
  const intensity = 0.35 * squash(lufs, -17, 3.5) + 0.3 * squash(hits, 0.16, 0.05) + 0.25 * squash(light, 10.4, 0.55) + 0.1 * squash(bpm, 115, 18)

  const pieces = 240
  const peaks = Array.from({ length: pieces }, (_, i) => { let p = 0; for (let k = Math.floor((i * x.length) / pieces); k < ((i + 1) * x.length) / pieces; k += 3) p = Math.max(p, Math.abs(x[k])); return p })
  const top = Math.max(...peaks, 1e-6)
  let [from, to] = [0, x.length]
  const quiet = 0.004
  while (from < x.length && Math.abs(x[from]) < quiet) from++
  while (to > from && Math.abs(x[to - 1]) < quiet) to--
  const whole = Math.abs(full - x.length / RATE) < 1
  return {
    bpm, loudness: Math.round(lufs * 10) / 10, intensity: Math.round(intensity * 1000) / 1000,
    vector: [...mean.slice(1), ...spread.slice(1).map(v => v * 1.2), light * 0.8, noise * 4, hits * 10, Math.log2(bpm / 120), intensity * 4].map(v => Math.round(v * 1e4) / 1e4),
    peaks: peaks.map(p => Math.round((p / top) * 100) / 100), start: whole && from < x.length ? from / RATE : 0, end: whole && to > from ? to / RATE : full
  }
}
