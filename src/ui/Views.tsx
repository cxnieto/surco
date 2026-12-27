import { useCallback, useEffect, useMemo, useState } from 'react'
import { fromEpisode, fromFound, fromSong, fromStation, type App, type Track } from '../app'
import * as net from '../sources'
import { remember, setting, type Song } from '../store'
import { clock, hours, language, t } from '../text'
import { Button, Cover, heat, Icon } from './bits'

type Sort = 'added' | 'title' | 'artist' | 'seconds' | 'plays' | 'intensity'

export function SongMenu({ app, song, list, onClose }: { app: App; song: Song; list?: string; onClose: () => void }) {
  useEffect(() => { const f = (e: Event) => { if (!(e.target as Element).closest('.pop')) onClose() }; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }; window.addEventListener('pointerdown', f); window.addEventListener('keydown', k); return () => { window.removeEventListener('pointerdown', f); window.removeEventListener('keydown', k) } }, [onClose])
  const item = (label: string, f: () => void) => <button type="button" onClick={() => { onClose(); f() }}>{label}</button>
  const l = app.lists.find(x => x.id === list)
  return (
    <div className="pop">
      {item(t.playNext, () => app.enqueue(fromSong(song), true))}{item(t.addQueue, () => app.enqueue(fromSong(song)))}{song.sound && item(t.similar, () => app.similar(song))}
      <hr />{app.lists.filter(x => !x.songs.includes(song.id)).slice(0, 8).map(x => <button key={x.id} type="button" onClick={() => { onClose(); app.editList(x.id, { songs: [...x.songs, song.id] }) }}>{t.addTo.replace(/ a una lista| to a playlist/, '')}: {x.name}</button>)}{item(t.newList, () => app.saveList(song.title, [song.id]))}
      <hr />{song.source.kind === 'link' && <a href={song.source.page} target="_blank" rel="noreferrer" onClick={onClose}>{t.source} ({song.source.site})</a>}{l && item(t.removeFrom, () => app.editList(l.id, { songs: l.songs.filter(x => x !== song.id) }))}{item(t.removeSong, () => void app.remove(song))}
    </div>
  )
}

export function Rows({ app, songs, list }: { app: App; songs: Song[]; list?: string }) {
  const [menu, setMenu] = useState('')
  const close = useCallback(() => setMenu(''), [])
  const now = app.current?.song?.id
  return (
    <ul className="rows">
      {songs.map((s, i) => (
        <li key={s.id} className={`${s.id === now ? 'now' : ''} ${s.broken ? 'broken' : ''} ${menu === s.id ? 'open' : ''}`}>
          <button type="button" className="song" onClick={() => void app.play(songs.map(fromSong), i)} aria-label={`${t.play}: ${s.title}`}>
            <Cover image={s.cover} peaks={s.sound?.peaks} intensity={s.sound?.intensity} name={s.title} size={44} />
            <span className="names"><b>{s.title}</b><span>{s.artist}</span></span>
            <span className="album">{s.album}</span>
            <span className="mood">{s.sound && <><i style={{ width: `${Math.round(s.sound.intensity * 100)}%`, background: heat(s.sound.intensity) }} /><small>{s.sound.bpm} bpm</small></>}</span>
            <span className="length">{clock(s.seconds)}</span>
          </button>
          <Button icon="heart" label={s.liked ? t.unlike : t.like} on={!!s.liked} className="like" onClick={() => app.change(s, { liked: !s.liked })} />
          <Button icon="more" label={`${t.more}: ${s.title}`} onClick={() => setMenu(m => (m === s.id ? '' : s.id))} />
          {menu === s.id && <SongMenu app={app} song={s} list={list} onClose={close} />}
        </li>
      ))}
    </ul>
  )
}

export function SongsView({ app, add }: { app: App; add: React.ReactNode }) {
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<Sort>('added')
  const list = useMemo(() => {
    const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const w = fold(q)
    const value = (s: Song): number | string => (sort === 'added' ? -s.added : sort === 'plays' ? -s.plays : sort === 'seconds' ? s.seconds : sort === 'intensity' ? (s.sound?.intensity ?? 2) : fold(s[sort]))
    return app.songs.filter(s => !w || fold(`${s.title} ${s.artist} ${s.album} ${s.genre}`).includes(w)).sort((a, b) => { const [x, y] = [value(a), value(b)]; return x < y ? -1 : x > y ? 1 : (a.track ?? 0) - (b.track ?? 0) })
  }, [app.songs, q, sort])
  return (
    <section className="page">
      <header><h1>{t.views.songs}</h1><p>{t.count(list.length, hours(list.reduce((a, s) => a + s.seconds, 0)))}</p><div className="gap" />{add}</header>
      <div className="bar"><label className="field"><Icon name="search" /><input type="search" placeholder={t.search} aria-label={t.search} value={q} onChange={e => setQ(e.target.value)} /></label>
        <select aria-label={t.sort} value={sort} onChange={e => setSort(e.target.value as Sort)}>{([['added', t.added], ['title', t.title], ['artist', t.artist], ['plays', t.plays], ['seconds', t.time], ['intensity', `${t.calm} / ${t.intense}`]] as const).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
        <button type="button" className="main" disabled={!list.length} onClick={() => void app.play(list.map(fromSong))}><Icon name="play" />{t.playAll}</button></div>
      {list.length ? <Rows app={app} songs={list} /> : <p className="none">{t.noMatch}</p>}
    </section>
  )
}

export function ListsView({ app }: { app: App }) {
  const [open, setOpen] = useState('')
  const l = app.lists.find(x => x.id === open)
  const liked = app.songs.filter(s => s.liked)
  const songs = open === 'liked' ? liked : (l?.songs.map(app.byId).filter((s): s is Song => !!s) ?? [])
  if (open === 'liked' || l) return (
    <section className="page">
      <header><Button icon="back" label={t.back} onClick={() => setOpen('')} />{l ? <input className="heading" aria-label={t.listName} value={l.name} onChange={e => app.editList(l.id, { name: e.target.value })} /> : <h1>{t.liked}</h1>}<p>{t.count(songs.length, hours(songs.reduce((a, s) => a + s.seconds, 0)))}</p></header>
      <div className="bar"><button type="button" className="main" disabled={!songs.length} onClick={() => void app.play(songs.map(fromSong), 0, l?.name ?? t.liked, songs.map(s => s.id))}><Icon name="play" />{t.playAll}</button>{l && <><button type="button" className="soft" onClick={() => app.smooth(l.id)}>{t.smooth}</button><button type="button" className="soft" onClick={() => { app.dropList(l.id); setOpen('') }}>{t.deleteList}</button></>}</div>
      <Rows app={app} songs={songs} list={l?.id} />
    </section>
  )
  const card = (id: string, name: string, inside: Song[]) => <button key={id} type="button" className="card" onClick={() => setOpen(id)}><span className="four">{inside.slice(0, 4).map(s => <Cover key={s.id} image={s.cover} peaks={s.sound?.peaks} intensity={s.sound?.intensity} name={s.title} size={84} />)}</span><b>{name}</b><span>{t.songsIn(inside.length)}</span></button>
  return (
    <section className="page"><header><h1>{t.views.lists}</h1></header>
      {!app.lists.length && <p className="none">{t.noLists}</p>}
      <div className="cards">{liked.length > 0 && card('liked', t.liked, liked)}{app.lists.map(x => card(x.id, x.name, x.songs.map(app.byId).filter((s): s is Song => !!s)))}</div>
    </section>
  )
}

/** Asks for something online and keeps only the last answer. */
function useAsked<T>(ask: () => Promise<T>, keys: unknown[]) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true })
  useEffect(() => {
    let old = false
    set(s => ({ data: s.data, loading: true }))
    const timer = setTimeout(() => ask().then(data => { if (!old) set({ data, loading: false }) }, e => { if (!old) set({ error: (e as Error).message, loading: false }) }), 250)
    return () => { old = true; clearTimeout(timer) }
  }, keys)
  return state
}
const Status = ({ s }: { s: { error?: string; loading: boolean } }) => <p className="none" role="status">{s.error ? t.offline(s.error) : s.loading ? t.searching : ''}</p>

const Finds = ({ app, list }: { app: App; list: net.Found[] }) => (
  <ul className="rows finds">{list.map((f, i) => { const mine = app.has(f.id); return (
    <li key={f.id} className={app.current?.found?.id === f.id || app.current?.song?.id === f.id ? 'now' : ''}>
      <button type="button" className="song" aria-label={`${t.play}: ${f.title}`} onClick={() => void app.play(list.map((x): Track => { const s = app.byId(x.id); return s ? fromSong(s) : fromFound(x) }), i)}><Cover image={f.cover} name={f.title} size={44} /><span className="names"><b>{f.title}</b><span>{f.artist}</span></span><span className="album">{f.genre}</span><span className="length">{clock(f.seconds)}</span></button>
      <button type="button" className="soft" disabled={mine} onClick={() => void app.save([f])}><Icon name={mine ? 'check' : 'plus'} />{mine ? t.saved : t.save}</button>
    </li>) })}</ul>
)

export function ExploreView({ app }: { app: App }) {
  const [genre, setGenre] = useState('')
  const [album, setAlbum] = useState<net.Album | null>(null)
  const q = app.search.trim()
  const [originals, setOriginals] = useState(() => { try { return localStorage.getItem('originals') !== '0' } catch { return true } })
  const [more, setMore] = useState<{ list: net.Found[]; page: number; busy: boolean; end: boolean }>({ list: [], page: 0, busy: false, end: false })
  const songs = useAsked(() => { setMore({ list: [], page: 0, busy: false, end: false }); return net.songs(q, genre, 0, originals) }, [q, genre, originals])
  const found = [...(songs.data ?? []), ...more.list.filter(s => !songs.data?.some(x => x.id === s.id))]
  const next = async () => {
    setMore(m => ({ ...m, busy: true }))
    const list = await net.songs(q, genre, more.page + 1, originals).catch(() => [])
    setMore(m => ({ list: [...m.list, ...list.filter(s => !m.list.some(x => x.id === s.id))], page: m.page + 1, busy: false, end: !list.length }))
  }
  const filter = () => { setOriginals(!originals); try { localStorage.setItem('originals', originals ? '0' : '1') } catch { /* private window */ } }
  const albums = useAsked(() => net.searchAlbums(q || genre.replace(/\/.*/, '')), [q, genre])
  const inside = useAsked(() => (album ? net.albumSongs(album) : Promise.resolve([])), [album])
  if (album) return (
    <section className="page"><header><Button icon="back" label={t.back} onClick={() => setAlbum(null)} /><h1>{album.title}</h1><p>{[album.artist, album.year].filter(Boolean).join(', ')}</p></header>
      {!inside.loading && inside.data?.length ? <><div className="bar"><button type="button" className="main" onClick={() => void app.play(inside.data!.map(fromFound))}><Icon name="play" />{t.playAll}</button><button type="button" className="soft" onClick={() => void app.save(inside.data!)}>{t.saveAll}</button></div><Finds app={app} list={inside.data} /></> : <Status s={inside} />}
    </section>
  )
  return (
    <section className="page"><header><h1>{t.views.explore}</h1><p>{t.exploreLead}</p></header>
      <div className="bar"><label className="field"><Icon name="search" /><input type="search" placeholder={t.exploreSearch} aria-label={t.exploreSearch} value={app.search} onChange={e => { app.search = e.target.value; app.tell() }} /></label></div>
      {!q && <div className="chips">{['', ...t.genres].map(g => <button key={g} type="button" aria-pressed={genre === g} onClick={() => setGenre(g)}>{g || t.popular}</button>)}</div>}
      {!q && !genre && <div className="ours"><header><div><h2>{t.oursTitle}</h2><p>{t.oursLead}</p></div><button type="button" className="main" onClick={() => void app.play(net.OURS.map(fromFound))}><Icon name="play" />{t.playAll}</button><button type="button" className="soft" onClick={() => void app.save(net.OURS)}>{t.saveAll}</button></header>
        <div className="shelf">{net.OURS.map((s, i) => <button key={s.id} type="button" className="card" aria-label={`${t.play}: ${s.title}`} onClick={() => void app.play(net.OURS.map(fromFound), i)}><Cover image={s.cover} name={s.title} size={132} /><b>{s.title}</b><span>{s.genre}</span></button>)}</div></div>}
      <div className="split"><div><h2>{t.songsFound}</h2><label className="only"><input type="checkbox" checked={originals} onChange={filter} />{t.onlyOriginals}</label>{found.length ? <><Finds app={app} list={found} />{more.end ? <p className="small">{t.noMore}</p> : <button type="button" className="soft more" disabled={more.busy} onClick={() => void next()}>{more.busy ? t.searching : t.moreSongs}</button>}</> : <Status s={songs} />}</div>
        <div><h2>{t.albumsFound}</h2>{albums.data?.length ? <div className="cards small">{albums.data.map(a => <button key={a.id} type="button" className="card" onClick={() => setAlbum(a)}><Cover image={a.cover} name={a.title} size={132} /><b>{a.title}</b><span>{a.artist}</span></button>)}</div> : <Status s={albums} />}</div></div>
    </section>
  )
}

const land = new Intl.DisplayNames([language], { type: 'region' })
export function RadioView({ app }: { app: App }) {
  const [q, setQ] = useState('')
  const [country, setCountry] = useState<string | null>(null)
  useEffect(() => { void setting<string>('country').then(c => setCountry(c ?? navigator.language.split('-')[1] ?? (Intl.DateTimeFormat().resolvedOptions().timeZone === 'America/Panama' ? 'PA' : '')), () => setCountry('')) }, [])
  const places = useAsked(net.countries, [])
  const list = useAsked(() => (country === null ? new Promise<net.Station[]>(() => {}) : net.stations(q.trim(), country)), [q.trim(), country])
  return (
    <section className="page"><header><h1>{t.views.radio}</h1></header>
      <div className="bar"><label className="field"><Icon name="search" /><input type="search" placeholder={t.radioSearch} aria-label={t.radioSearch} value={q} onChange={e => setQ(e.target.value)} /></label>
        <select aria-label={t.country} value={country ?? ''} onChange={e => { setCountry(e.target.value); void remember('country', e.target.value) }}><option value="">{t.everywhere}</option>{country && !places.data?.some(p => p.code === country) && <option value={country}>{land.of(country)}</option>}{[...(places.data ?? [])].map(p => ({ ...p, name: land.of(p.code) ?? p.code })).sort((a, b) => a.name.localeCompare(b.name)).map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select></div>
      {list.data?.length ? <ul className="stations">{list.data.map(s => <li key={s.id}><button type="button" aria-pressed={app.current?.station?.id === s.id} onClick={() => void app.play([fromStation(s)])}><Cover image={s.icon} name={s.name} size={56} /><span className="names"><b>{s.name}</b><span>{s.tags.join(', ') || s.country}</span></span></button></li>)}</ul> : list.loading || list.error ? <Status s={list} /> : <p className="none">{t.noMatch}</p>}
    </section>
  )
}

export function ShowsView({ app }: { app: App }) {
  const [q, setQ] = useState('')
  const [show, setShow] = useState<net.Show | null>(null)
  const [mine, setMine] = useState<net.Show[]>([])
  useEffect(() => { void setting<net.Show[]>('shows').then(s => setMine(s ?? []), () => {}) }, [])
  const found = useAsked(() => (q.trim() ? net.shows(q.trim()) : Promise.resolve([])), [q.trim()])
  const list = useAsked(() => (show ? net.episodes(show) : Promise.resolve([])), [show])
  const follow = (s: net.Show) => { const next = mine.some(m => m.id === s.id) ? mine.filter(m => m.id !== s.id) : [...mine, s]; setMine(next); void remember('shows', next) }
  const day = new Intl.DateTimeFormat(language, { dateStyle: 'medium' })
  if (show) return (
    <section className="page"><header><Button icon="back" label={t.back} onClick={() => setShow(null)} /><h1>{show.name}</h1><p>{show.author}</p><Button icon="heart" label={mine.some(m => m.id === show.id) ? t.unlike : t.like} on={mine.some(m => m.id === show.id)} className="like" onClick={() => follow(show)} /></header>
      {list.error ? <p className="none">{t.closedFeed}</p> : list.data?.length && !list.loading ? <ul className="episodes">{list.data.map((e, i) => <li key={e.id} className={app.current?.episode?.id === e.id ? 'now' : ''}><button type="button" onClick={() => void app.play(list.data!.slice(i).map(fromEpisode))}><b>{e.title}</b><span>{e.about}</span><small>{[Number.isNaN(Date.parse(e.date)) ? '' : day.format(new Date(e.date)), e.seconds ? hours(e.seconds) : ''].filter(Boolean).join(', ')}</small></button></li>)}</ul> : <Status s={list} />}
    </section>
  )
  const cards = (l: net.Show[]) => <div className="cards">{l.map(s => <button key={s.id} type="button" className="card" onClick={() => setShow(s)}><Cover image={s.art} name={s.name} size={168} /><b>{s.name}</b><span>{s.author}</span></button>)}</div>
  return (
    <section className="page"><header><h1>{t.views.shows}</h1><p>{t.showLead}</p></header>
      <div className="bar"><label className="field"><Icon name="search" /><input type="search" placeholder={t.showSearch} aria-label={t.showSearch} value={q} onChange={e => setQ(e.target.value)} /></label></div>
      {!q.trim() ? cards(mine) : found.data?.length ? cards(found.data) : found.loading || found.error ? <Status s={found} /> : <p className="none">{t.noPodcast}</p>}
    </section>
  )
}
