import { flow, likeThis, route } from './audio/map'
import type { Song } from './store'

export interface Wish { songs: Song[]; why: string[]; online?: string }
type Words = { calm: string; intense: string; slow: string; fast: string; bpm: (a: number, b: number) => string; from: (a: string, b: string) => string; like: (a: string) => string; minutes: (n: number) => string; liked: string; fresh: string; old: string; by: (s: string) => string; years: (a: number, b: number) => string; rising: string; falling: string; all: string }

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[“”"'«»]/g, '').replace(/\s+/g, ' ').trim()

/** The song whose title best fits some words. */
export function named(songs: Song[], words: string): Song | null {
  const w = plain(words)
  if (!w) return null
  let [best, top] = [null as Song | null, 0]
  for (const s of songs) {
    const [title, both] = [plain(s.title), plain(`${s.title} ${s.artist}`)]
    const score = title === w ? 4 : both.startsWith(w) ? 3 : both.includes(w) ? 2 : w.includes(title) && title.length > 3 ? 1.5 : 0
    if (score > top) { top = score; best = s }
  }
  return best
}

const calm = /tranquil|calmad|relaj|suave|dormir|estudiar|concentr|leer|chill|calm|relax|sleep|study|focus|reading|soft|mellow/
const strong = /intens|energ|fuerte|fiesta|correr|gimnasio|entrenar|bailar|potente|movid|animad|party|workout|gym|running|\brun\b|dance|loud|hype|pump/

/** Turns a sentence into a queue. Moods come from how each song sounds, not from its labels. */
export function wish(sentence: string, songs: Song[], w: Words, now = Date.now()): Wish {
  const s = plain(sentence)
  const why: string[] = []
  const known = songs.filter(x => x.sound)
  const vectors = known.map(x => x.sound!.vector)

  const trip = s.match(/^(?:llevame |ve |viaja |camino |take me |go |a path )?(?:de|desde|from) (.+?) (?:a|hasta|hacia|to) (.+)$/)
  if (trip) {
    const [a, b] = [named(known, trip[1]), named(known, trip[2])]
    if (a && b && a !== b) return { songs: route(vectors, known.indexOf(a), known.indexOf(b)).map(i => known[i]), why: [w.from(a.title, b.title)] }
  }
  const twin = s.match(/(?:parecid[oa]s? a|como|similares? a|del estilo de|like|similar to)\s+(.+)$/)
  if (twin) { const a = named(known, twin[1]); if (a) return { songs: [a, ...likeThis(vectors, known.indexOf(a)).slice(0, 24).map(i => known[i])], why: [w.like(a.title)] } }

  let out = songs
  const keep = (label: string, test: (x: Song) => boolean) => { out = out.filter(test); why.push(label) }
  const ranked = [...known].sort((a, b) => a.sound!.intensity - b.sound!.intensity)
  const third = (from: number, to: number) => new Set(ranked.slice(Math.floor(ranked.length * from), Math.max(1, Math.ceil(ranked.length * to))))

  const rising = /de (?:lo )?(?:mas )?(?:tranquil|calmad)\w* a|(?:cada vez|poco a poco) mas (?:intens|fuert)|calm to|build(?:ing)? up|sub(?:e|iendo) poco/.test(s)
  const falling = /de (?:lo )?(?:mas )?(?:intens|fuert)\w* a|cada vez mas (?:tranquil|calmad|suave)|intense to|wind(?:ing)? down/.test(s)
  if (!rising && !falling) {
    if (/\b(?:nada|menos|not|less)\b.{0,6}(?:intens|fuert|loud)/.test(s) || calm.test(s)) { const set = third(0, 0.36); keep(w.calm, x => set.has(x)) }
    else if (strong.test(s)) { const set = third(0.64, 1); keep(w.intense, x => set.has(x)) }
  }
  const range = s.match(/(\d{2,3})\s*(?:-|a|y|to|and)\s*(\d{2,3})\s*bpm/), one = s.match(/(\d{2,3})\s*bpm/)
  if (range || one) { const [a, b] = range ? [+range[1], +range[2]] : [+one![1] - 6, +one![1] + 6]; keep(w.bpm(a, b), x => !!x.sound && x.sound.bpm >= a && x.sound.bpm <= b) }
  else if (/\brapid|\bfast|\bquick|acelerad/.test(s)) keep(w.fast, x => (x.sound?.bpm ?? 0) >= 120)
  else if (/\blent[oa]|\bslow/.test(s)) keep(w.slow, x => !!x.sound && x.sound.bpm <= 95)
  if (/favorit|me gustan|que amo|liked|loved/.test(s)) keep(w.liked, x => !!x.liked)
  if (/nuevas|recien|recent|\bnew\b/.test(s)) { const latest = new Set([...songs].sort((a, b) => b.added - a.added).slice(0, 30)); keep(w.fresh, x => latest.has(x)) }
  if (/hace tiempo|olvidad|no (?:he )?(?:escuch|oid)|forgotten|haven.?t (?:heard|played)|not played/.test(s)) keep(w.old, x => !x.last || now - x.last > 30 * 864e5)
  const decade = s.match(/(?:de los |anos |the )?(?:(?:19|20)?(\d)0)(?:s\b| ?(?:'s))/) ?? s.match(/(?:de los|anos) (?:19|20)?(\d)0\b/)
  const year = s.match(/\b(19\d\d|20\d\d)\b/)
  if (decade) { const d = Number(decade[1]), a = (d < 4 ? 2000 : 1900) + d * 10; keep(w.years(a, a + 9), x => !!x.year && x.year >= a && x.year < a + 10) }
  else if (year) keep(year[1], x => x.year === Number(year[1]))

  // An artist, an album or a genre of the library, named in the sentence.
  const words = ` ${s} `
  const names = new Map<string, (x: Song) => boolean>()
  for (const x of songs) for (const k of ['artist', 'album', 'genre'] as const) { const n = plain(x[k]); if (n.length > 2 && words.includes(` ${n} `)) names.set(x[k], y => plain(y.artist) === n || plain(y.album) === n || plain(y.genre) === n) }
  if (names.size) keep([...names.keys()].slice(0, 3).join(', '), x => [...names.values()].some(f => f(x)))

  const time = s.match(/(\d+)\s*(?:min|minutos|minutes)/), hours = /media hora|half an hour/.test(s) ? 0.5 : Number(s.match(/(\d+(?:[.,]\d+)?)\s*(?:h\b|hora|hour)/)?.[1]?.replace(',', '.') ?? (/\buna hora|an hour/.test(s) ? 1 : 0))
  const minutes = time ? +time[1] : hours * 60
  const everything = /^(?:pon |ponme |play |toca )?(?:algo|todo|musica|lo que sea|anything|something|everything|music|sorprendeme|surprise me)$/.test(s)
  if (!why.length && !rising && !falling && !everything && !minutes) {
    const words = s.replace(/^(?:pon(?:me)?|toca|quiero(?: escuchar)?|busca|play|find|i want(?: to hear)?)\s+/, '')
    const hits = songs.filter(x => plain(`${x.title} ${x.artist} ${x.album} ${x.genre}`).includes(words))
    return { songs: hits, why: hits.length ? [w.by(words)] : [], online: words }
  }
  if (!out.length) return { songs: [], why, online: s }

  let queue = [...out]
  if (rising || falling) { queue = queue.filter(x => x.sound).sort((a, b) => (a.sound!.intensity - b.sound!.intensity) * (rising ? 1 : -1)); why.push(rising ? w.rising : w.falling) }
  if (!rising && !falling) {
    for (let i = queue.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [queue[i], queue[j]] = [queue[j], queue[i]] }
    const heard = queue.filter(x => x.sound)
    if (heard.length > 2 && heard.length <= 400) queue = [...flow(heard.map(x => x.sound!.vector)).map(i => heard[i]), ...queue.filter(x => !x.sound)]
  }
  if (minutes) {
    if (rising || falling) { const many = Math.max(2, Math.round((minutes * 60) / (queue.reduce((a, x) => a + x.seconds, 0) / queue.length))); if (many < queue.length) queue = Array.from({ length: many }, (_, i) => queue[Math.round((i * (queue.length - 1)) / (many - 1))]) }
    let total = 0
    queue = queue.filter(x => total < minutes * 60 - x.seconds / 2 && (total += x.seconds))
    why.push(w.minutes(minutes))
  }
  return { songs: queue, why: why.length ? why : [w.all] }
}
export type { Words }
