import { useEffect, useMemo, useRef, useState } from 'react'
import { fromSong, type App } from '../app'
import { route } from '../audio/map'
import type { Song } from '../store'
import { t } from '../text'
import { Button, heat, Icon } from './bits'

type P = [number, number]

export function MapView({ app }: { app: App }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const view = useRef({ x: 0, y: 0, k: 1 })
  const shown = useRef(new Map<string, P>())
  const [mode, setMode] = useState<'play' | 'draw' | 'travel'>('play')
  const [from, setFrom] = useState<Song | null>(null)
  const [over, setOver] = useState<{ song: Song; x: number; y: number } | null>(null)
  const line = useRef<P[]>([])
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null)
  const fingers = useRef(new Map<number, P>())
  const songs = useMemo(() => app.songs.filter(s => s.spot && s.sound), [app.songs])
  const live = useRef({ songs, over, from, mode })
  live.current = { songs, over, from, mode }

  const box = () => { const c = canvas.current!; const w = c.clientWidth, h = c.clientHeight, low = 150; return { w, h, cx: w / 2, cy: (h - low) / 2 + 56, sx: w * 0.42, sy: (h - low) * 0.44 } }
  const toScreen = ([x, y]: P): P => { const b = box(), v = view.current; return [b.cx + (x * b.sx + v.x) * v.k, b.cy + (y * b.sy + v.y) * v.k] }
  const size = () => { const b = box(); return Math.max(5, Math.min(17, Math.sqrt((b.w * b.h) / Math.max(24, live.current.songs.length)) * 0.13)) * Math.sqrt(view.current.k) }

  useEffect(() => {
    const el = canvas.current!
    const c = el.getContext('2d')!
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const levels = new Uint8Array(1024)
    let frame = 0
    const paint = (time: number) => {
      frame = requestAnimationFrame(paint)
      const ratio = Math.min(2, devicePixelRatio)
      const [w, h] = [el.clientWidth, el.clientHeight]
      if (el.width !== Math.round(w * ratio) || el.height !== Math.round(h * ratio)) { el.width = Math.round(w * ratio); el.height = Math.round(h * ratio) }
      c.setTransform(ratio, 0, 0, ratio, 0, 0)
      c.clearRect(0, 0, w, h)
      const { songs, over, from, mode } = live.current
      const now = app.current?.song?.id
      let beat = 0
      if (app.player.playing) { app.player.read(levels); let s = 0; for (let i = 1; i < 12; i++) s += levels[i]; beat = still ? 0 : Math.max(0, s / 11 / 255 - 0.35) * 1.6 }
      const r = size()
      const at = new Map<string, P>()
      for (const s of songs) {
        // Songs glide to their new place when the map changes.
        const old = shown.current.get(s.id) ?? s.spot!
        const p: P = still ? s.spot! : [old[0] + (s.spot![0] - old[0]) * 0.08, old[1] + (s.spot![1] - old[1]) * 0.08]
        shown.current.set(s.id, p)
        at.set(s.id, toScreen(p))
      }
      const way = app.way.map(id => at.get(id)).filter((p): p is P => !!p)
      if (way.length > 1) {
        c.lineWidth = 2; c.lineJoin = 'round'
        const list = app.way.map(app.byId).filter((s): s is Song => !!s?.sound)
        for (let i = 1; i < way.length; i++) { c.strokeStyle = heat(list[i]?.sound!.intensity ?? 0.5, 0.75); c.beginPath(); c.moveTo(...way[i - 1]); c.lineTo(...way[i]); c.stroke() }
      }
      const inWay = new Set(app.way)
      for (const s of songs) {
        const [x, y] = at.get(s.id)!
        if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue
        const me = s.id === now, hot = over?.song.id === s.id || from?.id === s.id
        const big = r * (me ? 1.6 + beat * 0.7 : hot ? 1.35 : 1)
        if (me) for (const k of [2.4, 1.7]) { c.fillStyle = heat(s.sound!.intensity, 0.14); c.beginPath(); c.arc(x, y, big * k * (1 + beat * 0.25), 0, 7); c.fill() }
        c.fillStyle = heat(s.sound!.intensity, app.way.length > 1 && !inWay.has(s.id) && !me && !hot ? 0.4 : 1)
        c.beginPath(); c.arc(x, y, big, 0, 7); c.fill()
        if (s.liked || hot || me) { c.strokeStyle = '#fff3ec'; c.lineWidth = me || hot ? 2 : 1.2; c.stroke() }
      }
      // Names go where there is room for them, and the one that plays always has it.
      c.font = '500 12.5px "Figtree Variable", sans-serif'
      c.textAlign = 'center'
      const used: [number, number, number, number][] = []
      const first = [...songs].sort((a, b) => Number(b.id === now) - Number(a.id === now) || b.plays - a.plays || a.id.localeCompare(b.id))
      let free = 26 + Math.round(view.current.k * 14)
      for (const s of first) {
        if (free <= 0) break
        const [x, y] = at.get(s.id)!
        const name = s.title.length > 24 ? `${s.title.slice(0, 23)}…` : s.title
        const wide = c.measureText(name).width / 2 + 5
        const top = y + r * (s.id === now ? 2 : 1) + 6
        const b: [number, number, number, number] = [x - wide, top, x + wide, top + 15]
        if (b[0] < 0 || b[2] > w || b[1] < 0 || b[3] > h) continue
        if (s.id !== now && (used.some(u => b[0] < u[2] && b[2] > u[0] && b[1] < u[3] && b[3] > u[1]) || songs.some(o => { const q = at.get(o.id)!; return o !== s && q[0] > b[0] - r && q[0] < b[2] + r && q[1] > b[1] - r && q[1] < b[3] + r }))) continue
        used.push(b)
        c.fillStyle = s.id === now ? '#fff3ec' : '#cdb8c6'
        c.fillText(name, x, top + 11)
        free--
      }
      if (mode === 'draw' && line.current.length > 1) { c.strokeStyle = '#fff3ec'; c.lineWidth = 3; c.lineCap = 'round'; c.beginPath(); for (const p of line.current) c.lineTo(...p); c.stroke() }
    }
    frame = requestAnimationFrame(paint)
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoom(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.offsetX, e.offsetY) }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => { cancelAnimationFrame(frame); el.removeEventListener('wheel', wheel) }
  }, [app])

  const zoom = (by: number, x: number, y: number) => { const b = box(), v = view.current; const k = Math.max(0.7, Math.min(14, v.k * by)); const [px, py] = [(x - b.cx) / v.k - v.x, (y - b.cy) / v.k - v.y]; view.current = { k, x: (x - b.cx) / k - px, y: (y - b.cy) / k - py } }
  const spot = (e: React.PointerEvent): P => { const r = canvas.current!.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
  const near = (p: P) => { let [best, least] = [null as Song | null, size() + 9]; for (const s of songs) { const q = toScreen(s.spot!); const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < least) { least = d; best = s } } return best }

  const down = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId)
    const p = spot(e)
    fingers.current.set(e.pointerId, p)
    if (mode === 'draw' && fingers.current.size === 1) line.current = [p]
    else { line.current = []; drag.current = { x: p[0], y: p[1], vx: view.current.x, vy: view.current.y, moved: false } }
  }
  const move = (e: React.PointerEvent) => {
    const p = spot(e)
    if (fingers.current.size === 2 && fingers.current.has(e.pointerId)) {
      const [a0, b0] = [...fingers.current.values()]
      fingers.current.set(e.pointerId, p)
      const [a, b] = [...fingers.current.values()]
      zoom(Math.hypot(a[0] - b[0], a[1] - b[1]) / Math.hypot(a0[0] - b0[0], a0[1] - b0[1]), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
      if (drag.current) drag.current.moved = true
      return
    }
    if (line.current.length && mode === 'draw') { line.current.push(p); return }
    const d = drag.current
    if (d) { if (Math.hypot(p[0] - d.x, p[1] - d.y) > 5) d.moved = true; if (d.moved) view.current = { ...view.current, x: d.vx + (p[0] - d.x) / view.current.k, y: d.vy + (p[1] - d.y) / view.current.k }; return }
    if (e.pointerType === 'mouse') { const s = near(p); setOver(o => (o?.song === s ? o : s ? { song: s, x: toScreen(s.spot!)[0], y: toScreen(s.spot!)[1] } : null)) }
  }
  const up = (e: React.PointerEvent) => {
    fingers.current.delete(e.pointerId)
    const p = spot(e)
    if (mode === 'draw' && line.current.length > 1) {
      const path = line.current
      const wide = size() + 14
      line.current = []
      const touched = songs.map(s => { const q = toScreen(s.spot!); let [least, when] = [Infinity, 0]; path.forEach((a, i) => { const d = Math.hypot(a[0] - q[0], a[1] - q[1]); if (d < least) { least = d; when = i } }); return { s, least, when } }).filter(x => x.least < wide).sort((a, b) => a.when - b.when).map(x => x.s)
      setMode('play')
      if (!touched.length) return app.say(t.nothingDrawn, true)
      void app.play(touched.map(fromSong), 0, t.drawn(touched.length), touched.map(s => s.id))
      app.say(t.drawn(touched.length), false, { label: t.saveQueue, do: () => { app.saveList(`${touched[0].title} / ${touched.at(-1)!.title}`, touched.map(s => s.id)) } })
      return
    }
    const d = drag.current
    drag.current = null
    if (!d || d.moved || fingers.current.size) return
    const s = near(p)
    if (!s) return
    if (mode === 'travel') {
      if (!from) return setFrom(s)
      if (from.id === s.id) return
      const list = route(songs.map(x => x.sound!.vector), songs.findIndex(x => x.id === from.id), songs.indexOf(s)).map(i => songs[i])
      void app.play(list.map(fromSong), 0, t.why.from(from.title, s.title), list.map(x => x.id))
      setFrom(null); setMode('play')
      return
    }
    app.similar(s)
  }
  const pick = (m: typeof mode) => { setFrom(null); setMode(mode === m ? 'play' : m) }

  return (
    <section className={`map mode-${mode}`} aria-label={t.views.map}>
      <canvas ref={canvas} role="img" aria-label={t.count(songs.length, '')} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { fingers.current.clear(); drag.current = null; line.current = [] }} onPointerLeave={() => setOver(null)} />
      {over && !drag.current && <div className="tip" style={{ left: over.x, top: over.y - size() * (over.song.id === (app.current?.song?.id) ? 2.3 : 1.35) }}><b>{over.song.title}</b>{over.song.artist}<small>{over.song.sound!.bpm} bpm</small></div>}
      <div className="map-tools">
        <button type="button" aria-pressed={mode === 'draw'} onClick={() => pick('draw')}><Icon name="pen" />{t.draw}</button>
        <button type="button" aria-pressed={mode === 'travel'} onClick={() => pick('travel')}><Icon name="way" />{t.travel}</button>
        <Button icon="fit" label={t.fit} onClick={() => { view.current = { x: 0, y: 0, k: 1 } }} />
      </div>
      <p className="map-hint">{!songs.length ? t.mapSoon : mode === 'draw' ? t.drawHint : mode === 'travel' ? (from ? t.travelTo(from.title) : t.travelHint) : t.mapHint}</p>
      <div className="scale"><span>{t.calm}</span><i style={{ background: `linear-gradient(90deg, ${[0.05, 0.24, 0.43, 0.61, 0.8].map(v => heat(v)).join(', ')})` }} /><span>{t.intense}</span></div>
    </section>
  )
}
