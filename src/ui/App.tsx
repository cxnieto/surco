import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { fromFound, App as State, readLyrics, type View } from '../app'
import { createPortal } from 'react-dom'
import { bands } from '../audio/player'
import { OURS, trending, VERSION } from '../sources'
import { clock, switchLanguage, t } from '../text'
import { Button, Cover, Dialog, drawGroove, heat, Icon } from './bits'
import { MapView } from './Map'
import { ExploreView, ListsView, RadioView, ShowsView, SongsView } from './Views'

const app = new State()
if (location.hash === '#test') Object.assign(window, { app })
const views: View[] = ['map', 'songs', 'lists', 'explore', 'radio', 'shows']

export function App() {
  useSyncExternalStore(app.subscribe, app.snapshot)
  const [side, setSide] = useState<'queue' | 'words' | null>(null)
  const [sound, setSound] = useState(false)
  const [drop, setDrop] = useState(false)
  const [mini, setMini] = useState<Window | null>(null)
  const files = useRef<HTMLInputElement>(null)
  useEffect(() => { void app.start() }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest('input, textarea, select, dialog') || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === ' ' && !(e.target as Element).closest('button')) { e.preventDefault(); app.player.toggle() }
      if (e.key === 'ArrowRight') app.player.seek(app.player.at + 10)
      if (e.key === 'ArrowLeft') app.player.seek(app.player.at - 10)
      if (e.key === 'n') app.forward()
      if (e.key === 'p') app.back()
      if (e.key === '/') { e.preventDefault(); document.querySelector<HTMLInputElement>('.ask input')?.focus() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  useEffect(() => { const n = app.note; if (!n) return; const timer = setTimeout(() => { if (app.note?.id === n.id) { app.note = null; app.tell() } }, n.act ? 9000 : 5000); return () => clearTimeout(timer) }, [app.note])

  const float = async () => {
    if (mini) return mini.close()
    const w: Window = await (window as any).documentPictureInPicture.requestWindow({ width: 360, height: 188 })
    // The new window does not load our files, so it gets the rules themselves, with the addresses of the fonts complete.
    for (const s of document.styleSheets) {
      const rules = [...s.cssRules].map(r => r.cssText).join('\n')
      w.document.head.append(Object.assign(w.document.createElement('style'), { textContent: rules.replace(/url\("(?!data:)([^"]+)"\)/g, (_, u) => `url("${new URL(u, s.href ?? location.href)}")`) }))
    }
    w.document.title = 'Surco'
    w.document.documentElement.lang = document.documentElement.lang
    w.addEventListener('pagehide', () => setMini(null))
    setMini(w)
  }

  const dropped = async (e: React.DragEvent) => {
    e.preventDefault()
    setDrop(false)
    const items = [...e.dataTransfer.items].filter(i => i.kind === 'file')
    const plain = [...e.dataTransfer.files]
    const handles = items.length && 'getAsFileSystemHandle' in DataTransferItem.prototype ? (await Promise.all(items.map(i => (i as any).getAsFileSystemHandle()))).filter(Boolean) : []
    if (handles.length) await app.addHandles(handles)
    else await app.addFiles(plain.map(file => ({ file })))
  }
  const add = <span className="adders"><button type="button" className="soft" onClick={async () => { if (!(await app.addFolder())) files.current!.click() }}><Icon name="folder" />{t.addFolder}</button><button type="button" className="soft" onClick={() => files.current!.click()}><Icon name="plus" />{t.addFiles}</button></span>
  const welcome = app.ready && !app.songs.length && (app.view === 'map' || app.view === 'songs')
  return (
    <div className={`app ${side ? 'with-side' : ''}`} onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrop(true) } }} onDragLeave={e => { if (!e.relatedTarget) setDrop(false) }} onDrop={e => void dropped(e)}>
      <input ref={files} type="file" hidden multiple accept="audio/*,.lrc,.flac,.opus" onChange={e => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void app.addFiles(f.map(file => ({ file }))) }} />
      <nav aria-label={t.nav}><strong><Mark />Surco</strong>{views.map(v => <button key={v} type="button" aria-current={app.view === v ? 'page' : undefined} onClick={() => { app.view = v; app.tell() }}>{t.views[v]}</button>)}<button type="button" className="lang" onClick={switchLanguage}>{t.language}</button></nav>
      <main>
        {!welcome && app.view === 'map' && <><MapView app={app} /><Ask /></>}
        {!welcome && app.view === 'songs' && <SongsView app={app} add={add} />}
        {app.view === 'lists' && <ListsView app={app} />}{app.view === 'explore' && <ExploreView app={app} />}{app.view === 'radio' && <RadioView app={app} />}{app.view === 'shows' && <ShowsView app={app} />}
        {welcome && <Welcome add={add} />}
        <div className="notes" aria-live="polite">
          {app.locked && <p className="note">{t.locked}<button type="button" onClick={() => void app.unlock()}>{t.unlock}</button></p>}
          {app.heard && <p className="note quiet"><i className="spin" />{t.listening(...app.heard)}</p>}
          {app.note && <p className={`note ${app.note.bad ? 'bad' : ''}`} key={app.note.id}>{app.note.text}{app.note.act && <button type="button" onClick={app.note.act.do}>{app.note.act.label}</button>}</p>}
        </div>
      </main>
      {side && <aside aria-label={side === 'queue' ? t.queue : t.lyrics}>{side === 'queue' ? <Queue onClose={() => setSide(null)} /> : <Lyrics onClose={() => setSide(null)} />}</aside>}
      <Bar side={side} setSide={setSide} openSound={() => setSound(true)} float={'documentPictureInPicture' in window ? () => void float() : undefined} floating={!!mini} />
      {mini && createPortal(<Mini />, mini.document.body)}
      {sound && <Sound onClose={() => setSound(false)} />}
      {drop && <div className="dropping">{t.dropHere}</div>}
    </div>
  )
}

const Mark = () => <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13" /><path d="M16 7a9 9 0 0 1 9 9M7 16a9 9 0 0 0 9 9" /><circle cx="16" cy="16" r="3.500" className="dot" /></svg>

function Welcome({ add }: { add: React.ReactNode }) {
  const [busy, setBusy] = useState(false)
  const disc = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = disc.current!
    c.width = c.height = 1000
    const peaks = Array.from({ length: 240 }, (_, i) => Math.min(1, 0.25 + 0.6 * Math.abs(Math.sin(i * 0.21) * Math.sin(i * 0.037 + 1)) + 0.15 * Math.sin(i * 1.7) ** 2))
    drawGroove(c.getContext('2d')!, 1000, peaks, 0.42)
  }, [])
  const starter = async () => {
    setBusy(true)
    try {
      const lists = await Promise.all(['Ambient', 'Lo-Fi', 'Rock', 'Electronic', 'Hip-Hop/Rap'].map(g => trending(g).catch(() => [])))
      const seen = new Set<string>()
      await app.save(lists.flatMap(l => l.filter(f => f.seconds < 420 && !VERSION.test(f.title) && !seen.has(f.id) && seen.add(f.id)).slice(0, 4)))
    } catch (e) { app.say(t.offline((e as Error).message), true) }
    setBusy(false)
  }
  return <><canvas className="record" ref={disc} aria-hidden="true" /><section className="welcome"><div><h1>{t.tagline}</h1><p>{t.lead}</p>{add}<p className="small">{t.orDrop}</p><button type="button" className="main" disabled={busy} onClick={() => void starter()}><Icon name="play" />{busy ? t.searching : t.starter}</button><p className="small">{t.starterNote}</p><button type="button" className="soft" onClick={() => { void app.save(OURS); void app.play(OURS.map(fromFound)) }}>{t.playOurs}</button></div></section></>
}

function Ask() {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const go = (w: string) => { setText(''); setOpen(false); (document.activeElement as HTMLElement)?.blur(); app.ask(w) }
  return (
    <form className="ask" onSubmit={e => { e.preventDefault(); if (text.trim()) go(text) }} onFocus={() => setOpen(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <input aria-label={t.askLabel} placeholder={t.ask} value={text} onChange={e => setText(e.target.value)} /><button type="submit" aria-label={t.go} disabled={!text.trim()}><Icon name="send" /></button>
      {open && !text && <div className="examples">{t.examples.map(x => <button key={x} type="button" onClick={() => go(x)}>{x}</button>)}</div>}
    </form>
  )
}

/** Only this part follows the clock. */
const useClock = () => useSyncExternalStore(app.onClock, () => Math.floor(app.player.at * 4))

function Time() {
  useClock()
  const el = useRef<HTMLCanvasElement>(null)
  const p = app.player
  const q = app.current
  const total = p.length || q?.seconds || 0
  const peaks = q?.song?.sound?.peaks
  const at = total ? p.at / total : 0
  useEffect(() => {
    const c = el.current
    if (!c) return
    const [w, h] = [c.clientWidth * 2, 72]
    if (c.width !== w) { c.width = w; c.height = h }
    const g = c.getContext('2d')!
    g.clearRect(0, 0, w, h)
    const n = Math.max(1, Math.min(180, Math.floor(w / 9)))
    const heatOf = q?.song?.sound?.intensity ?? 0.45
    for (let i = 0; i < n; i++) {
      const v = peaks ? Math.max(...peaks.slice(Math.floor((i * peaks.length) / n), Math.floor(((i + 1) * peaks.length) / n) + 1)) : 0.12
      const tall = Math.max(5, v * h * 0.92)
      g.fillStyle = i / n <= at ? heat(heatOf + (v - 0.6) * 0.4) : '#5d4559'
      g.beginPath(); g.roundRect((i * w) / n, (h - tall) / 2, w / n - 3, tall, 3); g.fill()
    }
  })
  if (q?.station) return <p className="live">{t.live}</p>
  return <div className="time"><span>{clock(p.at)}</span><span className="wave"><canvas ref={el} aria-hidden="true" /><input type="range" aria-label={t.position} aria-valuetext={clock(p.at)} min={0} max={Math.max(1, total)} step={1} value={Math.min(p.at, total)} disabled={!q} onChange={e => p.seek(Number(e.target.value))} /></span><span>{clock(total)}</span></div>
}

/** A small window that stays on top of the others, with the line of the song that is being sung. */
function Mini() {
  useClock()
  const [q, p] = [app.current, app.player]
  const words = q?.song?.lyrics
  const lines = useMemo(() => (words ? readLyrics(words).filter(l => l.at !== null) : []), [words])
  const line = lines.findLast(l => l.at! <= p.at + 0.2)?.line
  const total = p.length || q?.seconds || 0
  return (
    <div className="mini">
      {q && <Cover key={q.key} image={q.cover} peaks={q.song?.sound?.peaks} intensity={q.song?.sound?.intensity} name={q.title} size={84} />}
      <span className="names"><b>{q?.title ?? t.empty}</b><span>{q?.artist}</span></span>
      <div className="keys"><Button icon="prev" label={t.previous} disabled={!q} onClick={() => app.back()} /><button type="button" className="big" disabled={!q} aria-label={p.playing ? t.pause : t.play} onClick={() => p.toggle()}><Icon name={p.playing ? 'pause' : 'play'} /></button><Button icon="next" label={t.forward} disabled={!app.queue[app.at + 1] && app.repeat !== 'all'} onClick={() => app.forward()} /></div>
      <p className="line-now">{line}</p>
      <progress max={Math.max(1, total)} value={total ? p.at : 0} aria-label={t.position} />
    </div>
  )
}

function Bar({ side, setSide, openSound, float, floating }: { side: string | null; setSide: (s: 'queue' | 'words' | null) => void; openSound: () => void; float?: () => void; floating: boolean }) {
  const q = app.current
  const p = app.player
  const [volume, setVolume] = useState(1)
  useEffect(() => setVolume(p.level), [app.ready])
  const next = app.queue[app.at + 1]
  return (
    <footer className="player">
      <div className="now-playing">{q ? <><Cover key={q.key} image={q.cover} peaks={q.song?.sound?.peaks} intensity={q.song?.sound?.intensity} name={q.title} size={56} /><span className="names"><b>{q.title}</b><span>{q.artist}{app.why && <em>{app.why}</em>}</span></span>{q.song && <Button icon="heart" label={q.song.liked ? t.unlike : t.like} on={!!q.song.liked} className="like" onClick={() => app.change(q.song!, { liked: !app.byId(q.song!.id)?.liked })} />}{q.found && !app.has(q.found.id) && <Button icon="plus" label={t.save} onClick={() => void app.save([q.found!])} />}</> : <span className="names"><span>{t.empty}</span></span>}</div>
      <div className="deck"><div className="keys"><Button icon="mix" label={t.mix} disabled={!next} onClick={() => app.mix()} /><Button icon="prev" label={t.previous} disabled={!q} onClick={() => app.back()} /><button type="button" className={`big ${p.waiting ? 'waiting' : ''}`} disabled={!q} aria-label={p.playing ? t.pause : t.play} onClick={() => p.toggle()}><Icon name={p.playing ? 'pause' : 'play'} /></button><Button icon="next" label={t.forward} disabled={!next && app.repeat !== 'all'} onClick={() => app.forward()} /><span className="repeat"><Button icon="repeat" label={t.repeat[app.repeat]} on={app.repeat !== 'off'} onClick={() => app.cycle()} />{app.repeat === 'one' && <sup>1</sup>}</span></div><Time /></div>
      <div className="extras"><Button icon="words" label={t.lyrics} on={side === 'words'} onClick={() => setSide(side === 'words' ? null : 'words')} /><Button icon="queue" label={t.queue} on={side === 'queue'} onClick={() => setSide(side === 'queue' ? null : 'queue')} /><Button icon="sliders" label={t.sound} onClick={openSound} />{float && <Button icon="mini" label={t.mini} on={floating} onClick={float} />}<label className="volume" title={t.volume}><Icon name="volume" /><input type="range" aria-label={t.volume} min={0} max={1} step={0.01} value={volume} style={{ '--v': `${volume * 100}%` } as React.CSSProperties} onChange={e => { const v = Number(e.target.value); setVolume(v); p.setVolume(v) }} onPointerUp={() => app.keepSound()} onKeyUp={() => app.keepSound()} /></label></div>
    </footer>
  )
}

function Queue({ onClose }: { onClose: () => void }) {
  const [from, setFrom] = useState(-1)
  const ids = app.queue.flatMap(q => (q.song ? [q.song.id] : []))
  return <><header><h2>{t.queue}</h2>{ids.length > 1 && <button type="button" className="soft" onClick={() => app.saveList(app.why || app.queue[0].title, ids)}>{t.saveQueue}</button>}<Button icon="close" label={t.close} onClick={onClose} /></header>
    <ol className="queue">{app.queue.map((q, i) => i < app.at - 1 ? null : <li key={q.key} className={`${i === app.at ? 'now' : ''} ${i < app.at ? 'past' : ''}`} draggable onDragStart={() => setFrom(i)} onDragOver={e => { if (from >= 0) e.preventDefault() }} onDrop={e => { if (from < 0) return; e.preventDefault(); e.stopPropagation(); app.shift(from, i); setFrom(-1) }}><button type="button" onClick={() => void app.jump(i)}><Cover image={q.cover} peaks={q.song?.sound?.peaks} intensity={q.song?.sound?.intensity} name={q.title} size={38} /><span className="names"><b>{q.title}</b><span>{q.artist}</span></span></button>{i !== app.at && <Button icon="close" label={`${t.removeFrom.split(' ')[0]}: ${q.title}`} onClick={() => app.unqueue(i)} />}</li>)}</ol></>
}

function Lyrics({ onClose }: { onClose: () => void }) {
  useClock()
  const words = app.current?.song?.lyrics
  const lines = useMemo(() => (words ? readLyrics(words) : []), [words])
  const now = lines.findLastIndex(l => l.at !== null && l.at <= app.player.at + 0.2)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => { list.current?.children[now]?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }, [now])
  return <><header><h2>{t.lyrics}</h2><Button icon="close" label={t.close} onClick={onClose} /></header><div className="lyrics" ref={list}>{lines.length ? lines.map((l, i) => l.at === null ? <p key={i}>{l.line}</p> : <button key={i} type="button" aria-current={i === now} onClick={() => app.player.seek(l.at!)}>{l.line || '♪'}</button>) : <p>{t.noLyrics}</p>}</div></>
}

const presets: Record<keyof typeof t.presets, number[]> = { flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0], bass: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0], voice: [-4, -3, -1, 1, 3, 4, 4, 2, 0, -1], bright: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6], night: [-7, -5, -3, 0, 1, 2, 2, 0, -2, -4] }
function Sound({ onClose }: { onClose: () => void }) {
  const p = app.player
  const set = (i: number, v: number) => { p.setGain(i, v); app.keepSound() }
  return (
    <Dialog title={t.sound} onClose={onClose}>
      {app.current?.station && <p className="none">{t.noEq}</p>}
      <div className="chips">{(Object.keys(presets) as (keyof typeof presets)[]).map(k => <button key={k} type="button" aria-pressed={presets[k].every((v, i) => v === p.gains[i])} onClick={() => presets[k].forEach((v, i) => set(i, v))}>{t.presets[k]}</button>)}</div>
      <div className="eq" role="group" aria-label={t.eq}>{bands.map((f, i) => <label key={f}><output>{p.gains[i] > 0 ? '+' : ''}{p.gains[i]}</output><input type="range" min={-12} max={12} step={1} value={p.gains[i]} aria-label={`${f} Hz`} onChange={e => set(i, Number(e.target.value))} onDoubleClick={() => set(i, 0)} /><span>{f < 1000 ? f : `${f / 1000}k`}</span></label>)}</div>
      <label className="line"><span>{t.fade}</span><input type="range" min={0} max={12} step={1} value={p.fade} onChange={e => { p.fade = Number(e.target.value); app.keepSound() }} /><output>{p.fade} s</output></label>
      <label className="line"><span>{t.even}<small>{t.evenNote}</small></span><input type="checkbox" checked={p.even} onChange={e => { p.setEven(e.target.checked); app.keepSound() }} /></label>
      <label className="line"><span>{t.sleep}</span><select value={app.sleepAt ? 'on' : '0'} onChange={e => app.sleep(Number(e.target.value))}>{app.sleepAt > 0 && <option value="on">{t.minutes(Math.max(1, Math.round((app.sleepAt - Date.now()) / 60_000)))}</option>}<option value="0">{t.never}</option>{[10, 20, 30, 45, 60, 90].map(m => <option key={m} value={m}>{t.minutes(m)}</option>)}</select></label>
    </Dialog>
  )
}
