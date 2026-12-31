// Uses the built player in Chrome with real audio files. The online services are answered from here, so the test does not depend on them.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
const music = '/tmp/surco-test'
mkdirSync(music, { recursive: true })
// Twelve short songs made of plain tones and noise: from slow and quiet to fast and loud.
const names = ['Marea', 'Niebla', 'Musgo', 'Patio', 'Velas', 'Domingo', 'Reflejo', 'Ámbar', 'Neón', 'Voltaje', 'Filo', 'Fuga']
names.forEach((name, i) => {
  const file = `${music}/${String(i + 1).padStart(2, '0')}.mp3`
  if (existsSync(file)) return
  const beat = 60 / (70 + i * 9), loud = 0.05 + i * 0.05, noise = i * 0.03
  const sound = `${loud}*sin(2*PI*${180 + i * 45}*t)*exp(-${1 + i * 0.6}*mod(t\\,${beat}))+${noise}*(random(0)*2-1)*exp(-14*mod(t\\,${beat}))+${loud / 2}*sin(2*PI*${90 + i * 8}*t)`
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `aevalsrc=${sound}:s=44100:d=14`, '-metadata', `title=${name}`, '-metadata', `artist=${i < 6 ? 'Oleaje' : 'Kilovatio'}`, '-metadata', `date=${1990 + i}`, '-b:a', '96k', file])
})
writeFileSync(`${music}/01.lrc`, '[00:00.00]First line\n[00:03.00]Second line\n[00:06.00]Third line')

const server = await preview({ preview: { port: 5189 }, logLevel: 'error' })
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] })
const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, locale: 'es-PA', timezoneId: 'America/Panama' })
const page = await context.newPage()
const errors = []
page.on('pageerror', e => errors.push(e.message))
page.on('console', m => { if (m.type() === 'error' && !/ERR_|404|CORS|Failed to load/.test(m.text())) errors.push(m.text()) })
const open = { 'access-control-allow-origin': '*' }
const reply = (route, body, type = 'application/json') => route.fulfill({ status: 200, headers: open, contentType: type, body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) })
const asked = []
await context.route(u => !u.href.startsWith('http://localhost:5189') && u.protocol.startsWith('http'), route => {
  const u = new URL(route.request().url())
  asked.push(u.href)
  if (u.hostname === 'api.audius.co') return /\/stream/.test(u.pathname) ? reply(route, readFileSync(`${music}/07.mp3`), 'audio/mpeg') : reply(route, { data: [1, 2, 3].map(i => ({ id: `a${i}-${u.searchParams.get('offset')}`, title: i === 3 ? 'Libre 3 (Remix)' : `Libre ${i + 3 * (Number(u.searchParams.get('offset')) / 40 || 0)}`, duration: 180, genre: 'Ambient', permalink: `/x/${i}`, is_streamable: true, user: { name: 'Autora' }, access: { stream: true } })) })
  if (u.hostname === 'api.openverse.org') return reply(route, { results: [{ id: 'j1', title: 'Banda Sur - Lluvia', creator: 'Banda Sur', duration: 200000, url: 'https://audio.jamendo.test/1.mp3', foreign_landing_url: 'https://jamendo.test/1', license_url: 'https://creativecommons.org/licenses/by/4.0/', genres: ['rock'], audio_set: { title: 'Sur' } }] })
  if (u.hostname === 'audio.jamendo.test') return reply(route, readFileSync(`${music}/05.mp3`), 'audio/mpeg')
  if (u.pathname.startsWith('/advancedsearch')) return reply(route, { response: { docs: [{ identifier: 'disco', title: 'Disco libre', creator: 'Banda', year: '2012' }] } })
  if (u.pathname.startsWith('/metadata/')) return reply(route, { metadata: { licenseurl: 'http://creativecommons.org/licenses/by/3.0/' }, files: [{ name: 'uno.mp3', format: 'VBR MP3', title: 'Uno', length: '14', track: '1' }, { name: 'uno.ogg', format: 'Ogg Vorbis' }] })
  if (u.pathname.startsWith('/download/')) return reply(route, readFileSync(`${music}/08.mp3`), 'audio/mpeg')
  if (u.hostname.includes('radio-browser')) return reply(route, u.pathname.includes('countries') ? [{ iso_3166_1: 'PA', stationcount: 90 }, { iso_3166_1: 'CR', stationcount: 80 }] : [{ stationuuid: 's1', name: 'Radio Prueba', url_resolved: 'https://radio.test/live', country: 'Panama', tags: 'salsa,tropical', favicon: '' }])
  if (u.hostname === 'radio.test') return route.fulfill({ status: 200, contentType: 'audio/mpeg', body: readFileSync(`${music}/09.mp3`) })
  if (u.hostname === 'itunes.apple.com') return reply(route, { results: [{ collectionId: 1, collectionName: 'Historias', artistName: 'Ana', artworkUrl600: '', feedUrl: 'https://feed.test/ok' }, { collectionId: 2, collectionName: 'Cerrado', artistName: 'Leo', artworkUrl600: '', feedUrl: 'https://feed.test/closed' }] })
  if (u.href === 'https://feed.test/ok') return reply(route, '<rss xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><item><title>Primero</title><description>&lt;img src=x onerror="window.hacked=1"&gt;Hola</description><guid>g1</guid><pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate><itunes:duration>14</itunes:duration><enclosure url="http://audio.test/1.mp3"/></item></channel></rss>', 'text/xml')
  if (u.hostname === 'audio.test') return route.fulfill({ status: 200, contentType: 'audio/mpeg', body: readFileSync(`${music}/03.mp3`) })
  return route.abort()
})

const step = async (name, f) => { const s = Date.now(); await f(); if (shots) await page.screenshot({ path: `${shots}/${name.replaceAll(' ', '-')}.png` }); console.log(`ok  ${name} (${Date.now() - s} ms)`) }
const state = (f, a) => page.evaluate(f, a)
const until = (f, a) => page.waitForFunction(f, a, { timeout: 60_000 })
const go = name => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
const ask = async words => { await go('Mapa'); await page.fill('.ask input', words); await page.keyboard.press('Enter'); await page.waitForTimeout(200) }
const queue = () => state(() => window.app.queue.map(q => q.title))

await page.goto('http://localhost:5189/#test')
await step('welcome', async () => { await page.waitForSelector('.welcome h1'); await page.waitForTimeout(400) })
await step('add files and listen to them', async () => {
  await page.setInputFiles('input[type=file]', [...names.map((_, i) => `${music}/${String(i + 1).padStart(2, '0')}.mp3`), `${music}/01.lrc`])
  await until(() => window.app.songs.length === 12 && window.app.songs.every(s => s.spot) && !window.app.heard)
  const s = await state(() => window.app.songs.map(s => [s.title, s.artist, s.year, s.sound.intensity, Math.round(s.seconds)]))
  assert.deepEqual(s[1].slice(0, 3), ['Niebla', 'Oleaje', 1991])
  assert.equal(s[0][4], 14)
  const mean = l => l.reduce((a, x) => a + x[3], 0) / l.length
  assert.ok(mean(s.slice(0, 4)) < mean(s.slice(8)), 'the loud and fast ones are the intense ones')
})
await step('click the map', async () => {
  await page.waitForTimeout(1200)
  const p = await state(() => { const c = document.querySelector('.map canvas'), r = c.getBoundingClientRect(), s = window.app.songs[0].spot; return [r.left + r.width / 2 + s[0] * r.width * 0.42, r.top + (r.height - 150) / 2 + 56 + s[1] * (r.height - 150) * 0.44] })
  await page.mouse.click(...p)
  await until(() => window.app.player.playing && window.app.player.at > 0.3)
  assert.equal(await state(() => window.app.current.title), 'Marea')
  assert.equal((await queue()).length, 12)
})
await step('one song goes into the next', async () => {
  await state(() => { window.app.player.fade = 2; window.app.player.seek(11.2) })
  const next = await state(() => window.app.queue[1].title)
  await until(t => window.app.current.title === t && window.app.player.playing, next)
  const at = await state(() => window.app.player.at)
  assert.ok(at < 3, `${at}`)
  const heard = await state(async () => { const b = new Uint8Array(1024); await new Promise(r => setTimeout(r, 300)); window.app.player.read(b); return b.reduce((a, x) => a + x, 0) })
  assert.ok(heard > 100, 'there is sound')
})
await step('the third song is really the third', async () => {
  // Each deck must hold the song that the page shows, also after the decks have taken a turn each.
  await page.waitForTimeout(2300)
  const next = await state(() => window.app.queue[2])
  await state(() => window.app.player.seek(11.2))
  await until(k => window.app.current.key === k, next.key)
  assert.equal(await state(() => window.app.player.now.src), await state(id => window.app.urls.get(id), next.song.id))
  await state(() => { window.app.player.fade = 4 })
})
await step('media keys do what they say', async () => {
  const was = await state(async () => { const p = window.app.player; p.pause(); p.pause(); const off = p.playing; window.app.toggle(); return off })
  assert.equal(was, false)
  await until(() => window.app.player.playing)
})
await step('a song that cannot be read does not stop the rest', async () => {
  await state(() => { const a = window.app, q = a.queue.slice(0, 3).map((t, i) => ({ ...t, key: `x${i}` })); q[0] = { ...q[0], song: { ...q[0].song, id: 'lost|1' }, title: 'Perdida' }; void a.play(q) })
  await until(() => window.app.current.key === 'x1' && window.app.player.playing)
  assert.match(await page.locator('.note').last().textContent(), /Perdida/)
})
await step('new files in a known folder', async () => {
  const bytes = [...readFileSync(`${music}/03.mp3`)]
  await state(async bytes => {
    const root = await navigator.storage.getDirectory(), dir = await root.getDirectoryHandle('music', { create: true })
    const f = await (await dir.getFileHandle('Alguien - Nueva.mp3', { create: true })).createWritable()
    await f.write(new Uint8Array([...bytes, 0])); await f.close()
    const db = await new Promise(ok => { indexedDB.open('surco', 1).onsuccess = e => ok(e.target.result) })
    await new Promise(ok => { const tx = db.transaction('settings', 'readwrite'); tx.objectStore('settings').put([dir], 'folders'); tx.oncomplete = ok })
    db.close()
  }, bytes)
  const [title, spot] = await state(async () => { const a = window.app; a.player.pause(); a.player.seek(5); await new Promise(r => setTimeout(r, 600)); return [a.current.title, a.player.at] })
  await page.reload()
  await until(() => window.app.songs.length === 13)
  // The queue waits where it was, without playing by itself.
  assert.equal(await state(() => window.app.current.title), title)
  assert.ok(Math.abs(await state(() => window.app.player.at) - spot) < 1.1)
  assert.equal(await state(() => window.app.player.playing), false)
  if (shots) await page.screenshot({ path: `${shots}/back.png` })
  await page.locator('.player').getByRole('button', { name: 'Reproducir', exact: true }).click()
  await until(at => window.app.player.playing && window.app.player.at >= at - 1, spot)
  // What is removed stays out the next time.
  await state(async () => { const a = window.app; a.player.pause(); const s = a.songs.at(-1); await a.remove(s); a.change(s, { plays: 1 }); await new Promise(r => setTimeout(r, 300)); a.note = null })
  await page.reload()
  await until(() => window.app.ready)
  await page.waitForTimeout(800)
  assert.equal(await state(() => window.app.songs.length), 12)
})
await step('draw a playlist', async () => {
  await page.getByRole('button', { name: 'Dibujar una lista' }).click()
  const c = await page.locator('.map canvas').boundingBox()
  await page.mouse.move(c.x + c.width * 0.08, c.y + c.height * 0.2)
  await page.mouse.down()
  for (let i = 1; i <= 60; i++) await page.mouse.move(c.x + c.width * (0.08 + 0.84 * (i / 60)), c.y + c.height * (0.48 + 0.36 * Math.sin(i / 3)))
  await page.mouse.up()
  const n = (await queue()).length
  assert.ok(n >= 2, `${n}`)
  await page.getByRole('button', { name: 'Guardar como lista' }).click()
  assert.equal(await state(() => window.app.lists[0].songs.length), n)
})
await step('written wishes', async () => {
  await ask('algo tranquilo para estudiar')
  const mood = () => state(() => { const q = window.app.queue.map(x => x.song.sound.intensity); return [Math.max(...q), q.length] })
  const all = await state(() => window.app.songs.map(s => s.sound.intensity).sort((a, b) => a - b))
  assert.ok((await mood())[0] <= all[5])
  await ask('de Marea a Fuga')
  const q = await queue()
  assert.equal(q[0], 'Marea'); assert.equal(q.at(-1), 'Fuga')
  await ask('de tranquila a intensa')
  const up = await state(() => window.app.queue.map(x => x.song.sound.intensity))
  assert.deepEqual(up, [...up].sort((a, b) => a - b))
  await ask('Kilovatio')
  assert.equal((await queue()).length, 6)
  await ask('canciones de los 90')
  assert.equal((await queue()).length, 10)
  await ask('polka zzz')
  assert.match(await page.locator('.note').last().textContent(), /No tengo nada así/)
})
await step('songs and menu', async () => {
  await go('Canciones')
  await page.fill('.field input', 'neon')
  assert.equal(await page.locator('.rows li').count(), 1)
  await page.getByRole('button', { name: 'Más opciones: Neón' }).click()
  await page.getByRole('button', { name: 'Quitar de Surco' }).click()
  assert.equal(await state(() => window.app.songs.length), 11)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  assert.equal(await state(() => window.app.songs.length), 12)
  await page.fill('.field input', '')
  await page.locator('.rows li').nth(2).getByRole('button', { name: 'Me gusta' }).click()
  assert.equal(await state(() => window.app.songs.filter(s => s.liked).length), 1)
})
await step('lyrics follow the song', async () => {
  await state(() => { const s = window.app.songs.find(s => s.title === 'Marea'); window.app.similar(s) })
  await page.getByRole('button', { name: 'Letra' }).click()
  await until(() => window.app.player.playing)
  await state(() => window.app.player.seek(4))
  await page.waitForSelector('.lyrics [aria-current=true]:has-text("Second")')
})
await step('the small window shows the line being sung', async () => {
  if (!(await state(() => 'documentPictureInPicture' in window))) return
  await page.getByRole('button', { name: 'Ventana pequeña siempre visible' }).click()
  await until(() => window.documentPictureInPicture.window?.document.querySelector('.mini .line-now')?.textContent.includes('line') && getComputedStyle(window.documentPictureInPicture.window.document.querySelector('.mini')).display === 'grid')
  const mini = await state(() => { const w = window.documentPictureInPicture.window; return { title: w.document.querySelector('.names b').textContent, back: w.getComputedStyle(w.document.querySelector('.mini')).backgroundColor, html: w.document.body.innerHTML } })
  assert.equal(mini.title, 'Marea')
  assert.equal(await state(() => [...window.documentPictureInPicture.window.document.querySelectorAll('.mini button')].filter(b => b.offsetWidth > 20).length), 3)
  assert.equal(mini.back, 'rgb(26, 15, 28)')
  if (shots) { const view = await context.newPage(); await view.setViewportSize({ width: 360, height: 188 }); await view.setContent(await state(() => [...document.querySelectorAll('style, link[rel=stylesheet]')].map(e => e.tagName === 'LINK' ? `<link rel=stylesheet href="${e.href}">` : e.outerHTML).join('')) + mini.html); await view.waitForTimeout(500); await view.screenshot({ path: `${shots}/mini.png` }); await view.close() }
  await page.getByRole('button', { name: 'Ventana pequeña siempre visible' }).click()
  await until(() => !window.documentPictureInPicture.window)
})
await step('equalizer', async () => {
  await page.getByRole('button', { name: 'Sonido' }).click()
  await page.getByRole('button', { name: 'Graves' }).click()
  assert.equal(await state(() => window.app.player.gains[0]), 6)
})
await page.keyboard.press('Escape')
await step('explore and save', async () => {
  await go('Explorar')
  await page.getByRole('button', { name: 'Reproducir: Libre 1' }).click()
  await until(() => window.app.current.title === 'Libre 1' && window.app.player.at > 0.2)
  await page.getByRole('button', { name: 'Guardar en tu mapa' }).first().click()
  await until(() => window.app.songs.length === 13 && window.app.songs.at(-1).spot)
  assert.equal(await page.getByText('Libre 3 (Remix)').count(), 0)
  await page.getByLabel('Solo originales').uncheck()
  await page.getByText('Libre 3 (Remix)').first().waitFor()
  await page.getByRole('button', { name: 'Más canciones' }).click()
  await page.getByRole('button', { name: 'Reproducir: Libre 4' }).waitFor()
  await page.getByRole('button', { name: 'Rock', exact: true }).click()
  await page.getByRole('button', { name: 'Reproducir: Lluvia' }).click()
  await until(() => window.app.current.artist === 'Banda Sur' && window.app.player.at > 0.2)
  await page.getByRole('button', { name: 'Lo más escuchado' }).click()
  await page.getByRole('button', { name: 'Reproducir: Hora pico' }).click()
  await until(() => window.app.current.title === 'Hora pico' && window.app.player.at > 0.3 && window.app.queue.length === 12)
  await page.getByRole('button', { name: /Disco libre/ }).click()
  await page.getByRole('button', { name: 'Reproducir: Uno' }).click()
  await until(() => window.app.current.title === 'Uno' && window.app.player.at > 0.2)
})
await step('radio', async () => {
  await go('Radio')
  await page.getByRole('button', { name: /Radio Prueba/ }).click()
  await until(() => window.app.player.playing && window.app.player.at > 0.2)
  assert.ok(asked.some(u => u.includes('countrycode=PA')))
})
await step('podcasts', async () => {
  await go('Podcasts')
  await page.fill('.field input', 'historia')
  await page.getByRole('button', { name: /Cerrado/ }).click()
  await page.waitForSelector('text=no deja que otras páginas')
  await page.getByRole('button', { name: 'Volver' }).click()
  await page.getByRole('button', { name: /Historias/ }).click()
  await page.getByRole('button', { name: /Primero/ }).click()
  await until(() => window.app.player.at > 0.3)
  assert.equal(await state(() => window.hacked), undefined)
})
await step('all is there after closing and without internet', async () => {
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.waitForTimeout(1500)
  await context.setOffline(true)
  await page.reload()
  await until(() => window.app.songs.length === 13 && window.app.lists.length === 1)
  await state(() => window.app.similar(window.app.songs.find(s => s.title === 'Ámbar')))
  await until(() => window.app.player.playing && window.app.player.at > 0.3)
  assert.equal(await state(() => window.app.player.gains[0]), 6)
  await context.setOffline(false)
})
assert.deepEqual(errors, [])
console.log('all good')
await browser.close()
process.exit(0)
