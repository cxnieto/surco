import type { Song } from './store'

/** Every one of these is public, free and asks for no key. */
export type Found = Pick<Song, 'id' | 'title' | 'artist' | 'album' | 'genre' | 'year' | 'seconds' | 'source' | 'cover'>
export interface Station { id: string; name: string; url: string; country: string; tags: string[]; icon: string; bitrate: number; live: true }
export interface Show { id: string; name: string; author: string; art: string; feed: string }
export interface Episode { id: string; title: string; show: string; url: string; art: string; date: string; seconds: number; about: string }

const NAME = 'surco'
const safe = (u: unknown): string => { try { const x = new URL(String(u)); if (x.protocol === 'http:') x.protocol = 'https:'; return x.protocol === 'https:' ? x.href : '' } catch { return '' } }
const text = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? String(v).trim() : Array.isArray(v) ? text(v[0]) : '')

async function json(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!r.ok) throw new Error(`${new URL(url).hostname}: ${r.status}`)
  return r.json()
}

const AUDIUS = 'https://api.audius.co/v1/tracks'
const audius = (list: any[]): Found[] => (list ?? []).filter(t => t.is_streamable !== false && t.access?.stream !== false && t.duration > 45 && t.duration < 900).map(t => ({
  id: `audius:${t.id}`, title: text(t.title), artist: text(t.user?.name), album: '', genre: text(t.genre), year: Number(text(t.release_date).slice(0, 4)) || undefined, seconds: t.duration, cover: safe(t.artwork?.['480x480']) || undefined,
  source: { kind: 'link', site: 'Audius', url: `${AUDIUS}/${encodeURIComponent(t.id)}/stream?app_name=${NAME}`, page: `https://audius.co${text(t.permalink)}`, license: text(t.license) || undefined }
}))

export const trending = async (genre = '', page = 0) => audius((await json(`${AUDIUS}/trending?limit=40&offset=${page * 40}${genre ? `&genre=${encodeURIComponent(genre)}` : ''}&app_name=${NAME}`)).data)
const searchAudius = async (q: string, page: number) => audius((await json(`${AUDIUS}/search?query=${encodeURIComponent(q)}&limit=40&offset=${page * 40}&app_name=${NAME}`)).data)

/** Openverse opens the catalog of Jamendo, where artists publish their own songs under Creative Commons. Without a key it gives 20 at a time. */
async function jamendo(q: string, page: number): Promise<Found[]> {
  if (page > 11) return []
  const j = await json(`https://api.openverse.org/v1/audio/?q=${encodeURIComponent(q)}&source=jamendo&category=music&page_size=20&page=${page + 1}`)
  return (j.results as any[]).filter(r => r.duration > 45_000 && r.duration < 900_000 && safe(r.url)).map(r => {
    const artist = text(r.creator), whole = text(r.title)
    return {
      id: `jamendo:${r.id}`, title: whole.toLowerCase().startsWith(`${artist.toLowerCase()} - `) ? whole.slice(artist.length + 3) : whole, artist, album: text(r.audio_set?.title), genre: text(r.genres), seconds: r.duration / 1000, cover: safe(r.audio_set?.url ?? r.thumbnail) || undefined,
      source: { kind: 'link', site: 'Jamendo', url: safe(r.url), page: safe(r.foreign_landing_url), license: safe(r.license_url) || undefined }
    } as Found
  })
}

/** Words that say that a song is a version of somebody else's. */
export const VERSION = /\b(cover|remix|rmx|bootleg|karaoke|mash-?up|flip|nightcore|sped[ -]?up|slowed|tribute|type beat|remake|versi[oó]n de)\b/i

/** Songs of every place that has them, one of each in turn. It only fails when all of them do. */
export async function songs(q: string, genre: string, page: number, originals: boolean): Promise<Found[]> {
  const asked = q || genre.replace(/\/.*/, '')
  const lists = await Promise.allSettled([q ? searchAudius(q, page) : trending(genre, page), ...(asked ? [jamendo(asked, page)] : [])])
  const good = lists.flatMap(l => (l.status === 'fulfilled' ? [l.value.filter(s => !originals || !VERSION.test(s.title))] : []))
  if (!good.length) throw (lists[0] as PromiseRejectedResult).reason
  const seen = new Set<string>()
  return Array.from({ length: Math.max(...good.map(l => l.length)) }, (_, i) => good.flatMap(l => l[i] ?? [])).flat().filter(s => { const key = `${s.title}|${s.artist}`.toLowerCase(); return !seen.has(key) && seen.add(key) })
}

/** Written for this player and kept with it, so they play even when the other places do not answer. */
export const OURS: Found[] = ([
  ['aguacero', 'Aguacero en el zinc', 'Lo-Fi', 90], ['casco', 'Balcones del Casco', 'Bolero', 87], ['tranque', 'Hora pico', 'Dembow', 94], ['cumbia', 'Patio con bombillos', 'Cumbia', 92], ['esclusas', 'Sube el agua', 'Ambient', 100], ['corredor', 'Corredor de noche', 'Synthwave', 96],
  ['azotea', 'Azotea', 'House', 98], ['colibri', 'Colibrí', 'Drum & Bass', 93], ['cafe', 'Café de Boquete', 'Jazz', 67], ['monedas', 'Bolsillo lleno', 'Chiptune', 81], ['cerro', 'Hasta la bandera', 'Post-rock', 107], ['madrugada', 'Madrugada', 'Piano', 91]
] as const).map(([id, title, genre, seconds], i) => ({
  id: `surco:${id}`, title, artist: 'Surco', album: 'Surco, lado A', genre, year: 2026, track: i + 1, seconds, cover: `originals/${id}.svg`,
  source: { kind: 'link', site: 'Surco', url: `originals/${id}.mp3`, page: 'https://github.com/cxnieto/surco/blob/main/tools/compose.py', license: 'https://creativecommons.org/publicdomain/zero/1.0/' }
}))

export interface Album { id: string; title: string; artist: string; year: string; cover: string }
/** The net labels of the Internet Archive publish whole albums with free licenses. */
export async function searchAlbums(q: string): Promise<Album[]> {
  const words = q.replace(/[^\p{L}\p{N} ]/gu, ' ').trim()
  const query = `collection:netlabels AND mediatype:audio${words ? ` AND (${words.split(/\s+/).join(' AND ')})` : ''}`
  const j = await json(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(query)}&fl[]=identifier&fl[]=title&fl[]=creator&fl[]=year&rows=24&sort[]=downloads+desc&output=json`)
  return j.response.docs.map((d: any) => ({ id: text(d.identifier), title: text(d.title), artist: text(d.creator), year: text(d.year), cover: `https://archive.org/services/img/${encodeURIComponent(text(d.identifier))}` }))
}
export async function albumSongs(a: Album): Promise<Found[]> {
  const j = await json(`https://archive.org/metadata/${encodeURIComponent(a.id)}`)
  const files = (j.files as any[]).filter(f => /MP3/i.test(f.format))
  const best = files.filter(f => /VBR|320|256/i.test(f.format))
  return (best.length ? best : files).map((f, i) => {
    const [h, m, s] = `0:0:${f.length ?? 0}`.split(':').slice(-3).map(Number)
    return { id: `archive:${a.id}/${f.name}`, title: text(f.title) || text(f.name).replace(/\.mp3$/i, ''), artist: text(f.artist ?? f.creator) || a.artist, album: a.title, genre: text(f.genre), year: Number(a.year) || undefined, track: parseInt(f.track) || i + 1, seconds: h * 3600 + m * 60 + s, cover: a.cover, source: { kind: 'link', site: 'Internet Archive', url: `https://archive.org/download/${encodeURIComponent(a.id)}/${text(f.name).split('/').map(encodeURIComponent).join('/')}`, page: `https://archive.org/details/${encodeURIComponent(a.id)}`, license: safe(text(j.metadata?.licenseurl)) || undefined } } as Found
  })
}

const RADIO = ['https://de1.api.radio-browser.info', 'https://de2.api.radio-browser.info', 'https://fi1.api.radio-browser.info']
async function radio(path: string) { let last: unknown; for (const host of RADIO) try { return await json(host + path) } catch (e) { last = e } throw last }
export async function stations(q: string, country: string): Promise<Station[]> {
  const base = `limit=80&hidebroken=true&is_https=true&order=clickcount&reverse=true${country ? `&countrycode=${country}` : ''}`
  const lists = q ? await Promise.all([radio(`/json/stations/search?${base}&name=${encodeURIComponent(q)}`), radio(`/json/stations/search?${base}&tag=${encodeURIComponent(q.toLowerCase())}`)]) : [await radio(`/json/stations/search?${base}`)]
  const seen = new Set<string>()
  return lists.flat().map((s: any): Station => ({ id: text(s.stationuuid), name: text(s.name), url: text(s.url_resolved), country: text(s.country), tags: text(s.tags).split(',').filter(Boolean).slice(0, 3), icon: safe(s.favicon), bitrate: Number(s.bitrate) || 0, live: true })).filter(s => s.name && s.url.startsWith('https:') && !/\.m3u8/.test(s.url) && !seen.has(s.url) && seen.add(s.url))
}
export async function countries(): Promise<{ code: string; count: number }[]> { return (await radio('/json/countries?order=stationcount&reverse=true&hidebroken=true')).filter((c: any) => /^[A-Z]{2}$/.test(c.iso_3166_1)).map((c: any) => ({ code: c.iso_3166_1, count: c.stationcount })) }

export async function shows(q: string): Promise<Show[]> { return (await json(`https://itunes.apple.com/search?media=podcast&limit=30&term=${encodeURIComponent(q)}`)).results.map((r: any) => ({ id: String(r.collectionId), name: text(r.collectionName), author: text(r.artistName), art: safe(r.artworkUrl600), feed: safe(r.feedUrl) })).filter((s: Show) => s.feed) }

export async function episodes(show: Show): Promise<Episode[]> {
  const r = await fetch(show.feed, { signal: AbortSignal.timeout(20_000) })
  if (!r.ok) throw new Error(String(r.status))
  return readFeed(await r.text(), show)
}
export function readFeed(xml: string, show: Show): Episode[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml')
  const get = (e: Element, tag: string) => e.getElementsByTagName(tag)[0]?.textContent?.trim() ?? ''
  return [...doc.getElementsByTagName('item')].slice(0, 200).flatMap(e => {
    const url = safe(e.getElementsByTagName('enclosure')[0]?.getAttribute('url'))
    if (!url) return []
    const [h, m, s] = `0:0:${get(e, 'itunes:duration') || 0}`.split(':').slice(-3).map(Number)
    const about = new DOMParser().parseFromString(get(e, 'description') || get(e, 'itunes:summary'), 'text/html').body.textContent!.replace(/\s+/g, ' ').trim()
    return [{ id: get(e, 'guid') || url, title: get(e, 'title'), show: show.name, url, art: safe(e.getElementsByTagName('itunes:image')[0]?.getAttribute('href')) || show.art, date: get(e, 'pubDate'), seconds: h * 3600 + m * 60 + s || 0, about: about.slice(0, 260) }]
  })
}
