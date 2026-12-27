import { describe, expect, it } from 'vitest'
import { wish } from '../src/ask'
import { analyze, loudness, RATE } from '../src/audio/features'
import { flow, layout, likeThis, route } from '../src/audio/map'
import { readLyrics } from '../src/app'
import type { Song } from '../src/store'
import { t } from '../src/text'

/** A click on every beat over a soft tone. */
function clicks(bpm: number, seconds = 30, loud = 0.5) {
  const x = new Float32Array(RATE * seconds)
  const gap = (60 / bpm) * RATE
  for (let i = 0; i < x.length; i++) { const into = i % gap; x[i] = loud * (Math.sin(into * 0.5) * Math.exp(-into / 300) + 0.1 * Math.sin(i * 0.06)) }
  return x
}

describe('sound', () => {
  it.each([72, 95, 120, 140])('finds %i bpm', bpm => { expect(Math.abs(analyze(clicks(bpm)).bpm - bpm)).toBeLessThanOrEqual(2) })
  it('reads a very fast pulse at that speed or at half of it', () => { const { bpm } = analyze(clicks(168)); expect(Math.min(Math.abs(bpm - 168), Math.abs(bpm - 84))).toBeLessThanOrEqual(2) })
  it('measures loudness as the standard says', () => {
    // EBU Tech 3341: a 1 kHz tone at -23 dBFS on both channels reads -23 LUFS; on one channel, 3 dB less.
    const x = Float32Array.from({ length: RATE * 10 }, (_, i) => 10 ** (-23 / 20) * Math.sin((2 * Math.PI * 1000 * i) / RATE))
    expect(loudness(x)).toBeCloseTo(-26, 0)
  })
  it('finds the silence around the music', () => {
    const x = new Float32Array(RATE * 12)
    x.set(clicks(120, 8), RATE * 2)
    const s = analyze(x)
    expect(s.start).toBeCloseTo(2, 1); expect(s.end).toBeGreaterThan(9.5); expect(s.end).toBeLessThan(10.1)
  })
  it('survives silence and very short files', () => {
    for (const x of [new Float32Array(0), new Float32Array(100), new Float32Array(RATE * 3)]) expect(analyze(x).vector.every(Number.isFinite)).toBe(true)
  })
})

const groups = 4
const vectors = Array.from({ length: 40 }, (_, i) => Array.from({ length: 29 }, (_, k) => Math.sin((i % groups) * 7.3 + k * 1.7) * 3 + Math.sin(i * 12.9 + k * 78.2) * 0.5))
describe('map', () => {
  it('keeps alike songs together', () => {
    const y = layout(vectors)
    let good = 0
    y.forEach((p, i) => { const near = y.map((q, j) => [j, Math.hypot(p[0] - q[0], p[1] - q[1])]).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]).slice(0, 5); good += near.filter(([j]) => j % groups === i % groups).length / 5 })
    expect(good / y.length).toBeGreaterThan(0.95)
    expect(likeThis(vectors, 0).slice(0, 8).every(i => i % groups === 0)).toBe(true)
  })
  it('hardly moves when one song arrives', () => {
    const y = layout(vectors.slice(0, 39))
    const z = layout(vectors, [...y, null])
    const moved = y.map((p, i) => Math.hypot(p[0] - z[i][0], p[1] - z[i][1])).sort((a, b) => a - b)
    expect(moved[20]).toBeLessThan(0.35)
  })
  it('works with none, one and equal songs', () => { expect(layout([])).toEqual([]); expect(layout([vectors[0]])).toHaveLength(1); expect(layout(Array(6).fill(vectors[0])).flat().every(Number.isFinite)).toBe(true) })
  it('goes in small steps', () => {
    const line = Array.from({ length: 12 }, (_, i) => Array.from({ length: 29 }, () => i))
    expect(route(line, 0, 11)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(flow(line, 0)).toEqual(route(line, 0, 11))
  })
})

const song = (i: number): Song => ({ id: String(i), title: `Canción ${i}`, artist: i % 2 ? 'Ana' : 'Beto', album: '', genre: i % 3 ? 'Jazz' : 'Rock', year: 1985 + i, seconds: 200, source: { kind: 'file' }, added: i, plays: 0, last: i < 5 ? Date.now() : undefined, liked: i === 7, sound: { bpm: 70 + i * 5, loudness: -14, intensity: i / 20, vector: vectors[i], peaks: [], start: 0, end: 200 } })
const songs = Array.from({ length: 20 }, (_, i) => song(i))
const ids = (s: string) => wish(s, songs, t.why).songs.map(x => Number(x.id))
describe('wishes', () => {
  it.each(['algo tranquilo', 'música para dormir', 'something chill', 'nada intenso'])('%s', s => { const l = ids(s); expect(l.length).toBeGreaterThan(3); expect(Math.max(...l)).toBeLessThan(8) })
  it.each(['con energía', 'para el gimnasio', 'party music'])('%s', s => { const l = ids(s); expect(l.length).toBeGreaterThan(3); expect(Math.min(...l)).toBeGreaterThan(11) })
  it('understands numbers', () => {
    expect(ids('entre 100 y 120 bpm').sort((a, b) => a - b)).toEqual([6, 7, 8, 9, 10])
    expect(ids('algo, 20 minutos')).toHaveLength(6)
    expect(ids('una hora de jazz').length).toBeLessThanOrEqual(18)
    expect(ids('de los 80').every(i => i < 5)).toBe(true)
    expect(ids('1990')).toEqual([5])
  })
  it('understands names, memory and order', () => {
    expect(ids('pon a Ana').every(i => i % 2 === 1)).toBe(true)
    expect(ids('mis favoritas')).toEqual([7])
    expect(ids('las que no escucho hace tiempo').every(i => i >= 5)).toBe(true)
    expect(ids('de tranquila a intensa')).toEqual(songs.map((_, i) => i))
    expect(ids('Canción 13')).toEqual([13])
    expect(ids('como Canción 4')[0]).toBe(4)
    const trip = ids('de Canción 2 a Canción 17'); expect([trip[0], trip.at(-1)]).toEqual([2, 17])
  })
  it('says no when there is nothing', () => { const w = wish('polka zzz', songs, t.why); expect(w.songs).toEqual([]); expect(w.online).toBe('polka zzz') })
})

it('reads lyrics with and without times', () => {
  expect(readLyrics('[ti:x]\n[00:12.50][01:00.00]Hey\n[00:01.00]First')).toEqual([{ at: 1, line: 'First' }, { at: 12.5, line: 'Hey' }, { at: 60, line: 'Hey' }])
  expect(readLyrics('One\n\nTwo')).toEqual([{ at: null, line: 'One' }, { at: null, line: 'Two' }])
})
