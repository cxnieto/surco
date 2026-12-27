import { analyze } from './features'
import { layout, type Spot } from './map'

export type Job = { kind: 'sound'; x: Float32Array<ArrayBuffer>; full: number } | { kind: 'layout'; vectors: number[][]; old: (Spot | null)[] }

self.onmessage = ({ data: { id, job } }: MessageEvent<{ id: number; job: Job }>) => {
  try { postMessage({ id, out: job.kind === 'sound' ? analyze(job.x, job.full) : layout(job.vectors, job.old) }) } catch (e) { postMessage({ id, error: String((e as Error).message) }) }
}
