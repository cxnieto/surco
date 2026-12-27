import { RATE, type Sound } from './features'
import type { Spot } from './map'
import type { Job } from './worker'

let worker: Worker | undefined
let next = 0
const waiting = new Map<number, [(v: unknown) => void, (e: Error) => void]>()

function work<T>(job: Job): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }) => { const [ok, no] = waiting.get(data.id)!; waiting.delete(data.id); if (data.error) no(new Error(data.error)); else ok(data.out) }
    worker.onerror = e => { for (const [, no] of waiting.values()) no(new Error(e.message)); waiting.clear(); worker = undefined }
  }
  const id = next++
  return new Promise<T>((ok, no) => { waiting.set(id, [ok as (v: unknown) => void, no]); worker!.postMessage({ id, job }, job.kind === 'sound' ? [job.x.buffer] : []) })
}

/** Measures a song. `full` is its real length when only a part of it was read. */
export async function measure(bytes: ArrayBuffer, full?: number): Promise<Sound & { seconds: number }> {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes)
  const x = new Float32Array(audio.length)
  for (let c = 0; c < audio.numberOfChannels; c++) { const d = audio.getChannelData(c); for (let i = 0; i < x.length; i++) x[i] += d[i] / audio.numberOfChannels }
  const seconds = full ?? audio.duration
  return { ...(await work<Sound>({ kind: 'sound', x, full: seconds })), seconds }
}

export const place = (vectors: number[][], old: (Spot | null)[]) => work<Spot[]>({ kind: 'layout', vectors, old })
