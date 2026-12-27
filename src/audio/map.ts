/** Puts songs that sound alike close together, and finds the way from one to another. */

export type Spot = [number, number]

/** Every number weighs the same, whatever its unit. */
export function balance(rows: number[][]) {
  if (!rows.length) return []
  const n = rows.length
  const stats = rows[0].map((_, c) => { const m = rows.reduce((s, r) => s + r[c], 0) / n; return [m, Math.sqrt(rows.reduce((s, r) => s + (r[c] - m) ** 2, 0) / n) || 1] })
  return rows.map(r => r.map((v, c) => { const w = c === r.length - 1 ? 2 : c === r.length - 2 ? 1.3 : c >= 24 ? 1.2 : c >= 12 ? 0.6 : 0.9; return Math.max(-3, Math.min(3, (v - stats[c][0]) / stats[c][1])) * w }))
}

const gap = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2; return s }

/** The calmest go left and the most intense go right, so the map always reads the same way. */
function first(rows: number[][], old: (Spot | null)[]): Spot[] {
  const d = rows[0].length
  let v = Array.from({ length: d }, (_, i) => Math.sin(i * 12.9898 + 1))
  const calm = rows.map(r => r[d - 1])
  for (let k = 0; k < 40; k++) {
    const next = new Array<number>(d).fill(0)
    for (const r of rows) { const s = r.reduce((a, x, i) => a + (i === d - 1 ? 0 : x * v[i]), 0); for (let i = 0; i < d - 1; i++) next[i] += r[i] * s }
    const long = Math.hypot(...next) || 1
    v = next.map(x => x / long)
  }
  return rows.map((r, i) => old[i] ?? [calm[i] * 0.02, r.reduce((a, x, k) => a + x * v[k], 0) * 0.01])
}

/** t-SNE (van der Maaten, 2008). Songs that already had a place start from it, so the map does not jump when others arrive. */
export function layout(vectors: number[][], old: (Spot | null)[] = [], rounds = 600): Spot[] {
  const n = vectors.length
  if (n < 4) return vectors.map((_, i) => [n < 2 ? 0 : (i / (n - 1)) * 1.2 - 0.6, 0])
  const rows = balance(vectors)
  const P = new Float32Array(n * n)
  const near = Math.min(18, Math.max(2, (n - 1) / 3))
  for (let i = 0; i < n; i++) {
    const d = rows.map(r => gap(rows[i], r))
    let [low, high, beta] = [0, Infinity, 0.05]
    let p = new Float32Array(n)
    for (let k = 0; k < 50; k++) {
      let sum = 0
      p = Float32Array.from(d, (v, j) => { if (j === i) return 0; const e = Math.exp(-v * beta); sum += e; return e })
      let H = 0
      for (let j = 0; j < n; j++) { p[j] /= sum || 1; if (p[j] > 1e-9) H -= p[j] * Math.log(p[j]) }
      const off = H - Math.log(near)
      if (Math.abs(off) < 1e-4) break
      if (off > 0) { low = beta; beta = high === Infinity ? beta * 2 : (beta + high) / 2 } else { high = beta; beta = (beta + low) / 2 }
    }
    for (let j = 0; j < n; j++) P[i * n + j] = p[j]
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) P[i * n + j] = P[j * n + i] = Math.max(1e-12, (P[i * n + j] + P[j * n + i]) / (2 * n))
  const known = old.filter(Boolean).length > n * 0.6
  const scale = known ? 18 : 1
  const y = first(rows, old).map(([a, b], i) => (old[i] ? [a * scale, b * scale] : [a, b]) as Spot)
  const speed = y.map(() => [0, 0]), gain = y.map(() => [1, 1])
  const total = known ? Math.round(rounds * 0.5) : rounds
  const rate = Math.max(20, n / 6)
  const Q = new Float32Array(n * n)
  for (let t = 0; t < total; t++) {
    const push = !known && t < 120 ? 6 : 1
    let sum = 0
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const q = 1 / (1 + (y[i][0] - y[j][0]) ** 2 + (y[i][1] - y[j][1]) ** 2); Q[i * n + j] = Q[j * n + i] = q; sum += 2 * q }
    const pace = t < 150 ? 0.5 : 0.8
    const force = y.map(() => [0, 0])
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      if (i === j) continue
      const q = Q[i * n + j], m = 4 * (push * P[i * n + j] - q / sum) * q
      force[i][0] += m * (y[i][0] - y[j][0]); force[i][1] += m * (y[i][1] - y[j][1])
    }
    for (let i = 0; i < n; i++) for (const c of [0, 1]) {
      gain[i][c] = Math.max(0.01, Math.sign(force[i][c]) === Math.sign(speed[i][c]) ? gain[i][c] * 0.8 : gain[i][c] + 0.2)
      speed[i][c] = pace * speed[i][c] - rate * gain[i][c] * force[i][c]
      y[i][c] += speed[i][c]
    }
  }
  const mid = [0, 1].map(c => (Math.min(...y.map(p => p[c])) + Math.max(...y.map(p => p[c]))) / 2)
  const wide = Math.max(1e-6, ...y.map(p => Math.max(Math.abs(p[0] - mid[0]), Math.abs(p[1] - mid[1]))))
  const calm = rows.map(r => r.at(-1)!)
  const lean = y.reduce((s, p, i) => s + (p[0] - mid[0]) * calm[i], 0) < 0 && !known ? -1 : 1
  return apart(y.map(p => [((p[0] - mid[0]) / wide) * lean, (p[1] - mid[1]) / wide]))
}

/** No song hides another. */
function apart(y: Spot[]): Spot[] {
  const least = Math.min(0.085, 1 / Math.sqrt(y.length))
  for (let t = 0; t < 40; t++) for (let i = 0; i < y.length; i++) for (let j = i + 1; j < y.length; j++) {
    // The map is wider than tall, so it needs more room up and down.
    const [dx, dy] = [y[j][0] - y[i][0] || 1e-4 * (i + 1), (y[j][1] - y[i][1]) / 1.9]
    const d = Math.hypot(dx, dy)
    if (d >= least) continue
    const push = ((least - d) / d) * 0.5
    y[i][0] -= dx * push; y[j][0] += dx * push; y[i][1] -= dy * push * 1.9; y[j][1] += dy * push * 1.9
  }
  return y
}

export const likeThis = (vectors: number[][], i: number) => { const rows = balance(vectors); return rows.map((r, j) => [j, gap(rows[i], r)] as const).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]).map(([j]) => j) }

/** From one song to another in small steps: the shortest way through songs that sound alike. */
export function route(vectors: number[][], from: number, to: number): number[] {
  const rows = balance(vectors)
  const n = rows.length
  const cost = new Float64Array(n).fill(Infinity), back = new Int32Array(n).fill(-1), done = new Uint8Array(n)
  cost[from] = 0
  for (;;) {
    let i = -1
    for (let k = 0; k < n; k++) if (!done[k] && (i < 0 || cost[k] < cost[i])) i = k
    if (i < 0 || i === to || cost[i] === Infinity) break
    done[i] = 1
    // A long jump costs much more than two short ones, so the way goes through what is in between.
    for (let j = 0; j < n; j++) if (!done[j]) { const c = cost[i] + gap(rows[i], rows[j]) ** 1.3; if (c < cost[j]) { cost[j] = c; back[j] = i } }
  }
  const out = [to]
  while (out[0] !== from && back[out[0]] >= 0) out.unshift(back[out[0]])
  return out
}

/** Orders songs so that each one follows well from the one before. */
export function flow(vectors: number[][], start = 0): number[] {
  const rows = balance(vectors)
  const left = new Set(rows.keys())
  const out = [start]
  left.delete(start)
  while (left.size) { const a = rows[out.at(-1)!]; let [best, least] = [-1, Infinity]; for (const j of left) { const d = gap(a, rows[j]); if (d < least) { least = d; best = j } } out.push(best); left.delete(best) }
  return out
}
