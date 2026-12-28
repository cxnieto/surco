import { useEffect, useRef, useState, type ReactNode } from 'react'

const icons = {
  play: <path d="M7 4.500v15l12.500-7.500z" fill="currentColor" />, pause: <path d="M8 5v14M16 5v14" strokeWidth="4" />, next: <path d="M6 5.500v13l9-6.500zM18.500 5v14" />, prev: <path d="M18 5.500v13L9 12zM5.500 5v14" />,
  repeat: <path d="M17 3l3.500 3.500L17 10M20 6.500H8a4.500 4.500 0 0 0-4.500 4.500v1M7 21l-3.500-3.500L7 14M4 17.500h12a4.500 4.500 0 0 0 4.500-4.500v-1" />, mix: <path d="M17 4l3 3-3 3M17 14l3 3-3 3M4 7h3c5 0 6 10 11 10h2M4 17h3c2 0 3.300-1.600 4.300-3.500M20 7h-2c-1.800 0-3 1.300-4 3" />,
  heart: <path d="M12 20S4 15 4 9.200A4.200 4.200 0 0 1 12 7a4.200 4.200 0 0 1 8 2.200C20 15 12 20 12 20Z" />, volume: <path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9a4.500 4.500 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11" />, sliders: <path d="M6 4v9M6 17v3M12 4v3M12 11v9M18 4v10M18 18v2M4 15h4M10 9h4M16 16h4" />,
  mini: <path d="M20 11V5H4v14h7M14 14h7v6h-7z" />,
  list: <path d="M4 6h16M4 11h16M4 16h9M17 14v6M14 17h6" />, queue: <path d="M4 6h16M4 12h10M4 18h10M18 12v7.500M18 12l3 2" />, words: <path d="M4 5h16v11H11l-4.500 4v-4H4zM8 9h8M8 12h5" />, close: <path d="M6 6l12 12M18 6 6 18" />, more: <path d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth="3" />, search: <><circle cx="11" cy="11" r="6.500" /><path d="m16 16 4.500 4.500" /></>, plus: <path d="M12 5v14M5 12h14" />, check: <path d="m5 12.500 4.500 4.500L19 7" />, back: <path d="M14.500 5 8 12l6.500 7" />, pen: <path d="M4 20c4-1 3-6 7-7s4 3 7 0 2-6 3-9" />, way: <><circle cx="5" cy="18" r="2" /><circle cx="19" cy="6" r="2" /><path d="M7 18h6a3 3 0 0 0 0-6h-2a3 3 0 0 1 0-6h6" /></>, fit: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />, send: <path d="M12 20V5M6 11l6-6 6 6" />, folder: <path d="M3 6h6l2 2.500h10V19H3z" />
} satisfies Record<string, ReactNode>
export type IconName = keyof typeof icons
export const Icon = ({ name }: { name: IconName }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{icons[name]}</svg>
export const Button = ({ icon, label, on, ...rest }: { icon: IconName; label: string; on?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => <button type="button" title={label} aria-label={label} aria-pressed={on} {...rest} className={`round ${rest.className ?? ''}`}><Icon name={icon} /></button>

/** From calm blue to intense yellow. The same scale is used on the map, the covers and the time bar. */
const stops = [[96, 118, 255], [178, 92, 232], [255, 92, 138], [255, 128, 82], [255, 205, 84]]
export function heat(v: number, alpha = 1) {
  const x = Math.min(0.999, Math.max(0, (v - 0.05) / 0.75)) * (stops.length - 1)
  const i = Math.floor(x)
  const c = stops[i].map((a, k) => Math.round(a + (stops[i + 1][k] - a) * (x - i)))
  return `rgb(${c.join(' ')} / ${alpha})`
}

/** The groove of a record: each ring is a piece of the song and moves as much as the song is loud there. */
export function drawGroove(c: CanvasRenderingContext2D, size: number, peaks: number[], intensity: number, played = 0, beat = 0) {
  const mid = size / 2
  c.clearRect(0, 0, size, size)
  c.fillStyle = '#1a0f1c'
  c.beginPath(); c.arc(mid, mid, mid, 0, 7); c.fill()
  const rings = size > 160 ? 15 : size > 70 ? 8 : 5
  const [inner, outer] = [size * 0.17, size * 0.47]
  const step = (outer - inner) / rings
  c.lineWidth = Math.max(1, step * 0.42)
  c.lineCap = 'round'
  for (let r = 0; r < rings; r++) {
    const from = r / rings
    const part = peaks.slice(Math.floor(from * peaks.length), Math.floor(((r + 1) / rings) * peaks.length))
    c.beginPath()
    const turns = 96
    for (let a = 0; a <= turns; a++) {
      const p = part[Math.floor((a / turns) * (part.length - 1))] ?? 0
      const edge = Math.sin((a / turns) * Math.PI)
      const wave = Math.sin(a * 1.9 + r) * p * step * 0.42 * edge * (1 + beat * 0.5)
      const angle = (a / turns) * Math.PI * 2 - Math.PI / 2
      const radius = outer - r * step - step / 2 + wave
      c.lineTo(mid + Math.cos(angle) * radius, mid + Math.sin(angle) * radius)
    }
    c.strokeStyle = heat(intensity + (part.reduce((a, b) => a + b, 0) / (part.length || 1) - 0.5) * 0.35, played > 0 && from > played ? 0.28 : 1)
    c.stroke()
  }
  c.fillStyle = heat(intensity)
  c.beginPath(); c.arc(mid, mid, size * 0.115 * (1 + beat * 0.12), 0, 7); c.fill()
  c.fillStyle = '#1a0f1c'
  c.beginPath(); c.arc(mid, mid, size * 0.022, 0, 7); c.fill()
}

const seeded = (s: string) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return Array.from({ length: 60 }, () => { h = Math.imul(h ^ (h >>> 15), 2246822507); return ((h >>> 0) % 100) / 130 }) }

export function Cover({ image, peaks, intensity, name, size }: { image?: Blob | string; peaks?: number[]; intensity?: number; name: string; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [url, setUrl] = useState('')
  const [bad, setBad] = useState(false)
  useEffect(() => { setBad(false); if (!(image instanceof Blob)) return setUrl(image ?? ''); const u = URL.createObjectURL(image); setUrl(u); return () => URL.revokeObjectURL(u) }, [image])
  const show = url && !bad
  useEffect(() => { if (show || !ref.current) return; const px = Math.round(size * Math.min(2, devicePixelRatio)); ref.current.width = ref.current.height = px; drawGroove(ref.current.getContext('2d')!, px, peaks ?? seeded(name), intensity ?? 0.3) }, [show, peaks, intensity, name, size])
  return show ? <img className="cover" src={url} alt="" loading="lazy" width={size} height={size} referrerPolicy="no-referrer" onError={() => setBad(true)} /> : <canvas ref={ref} className="cover disc" style={{ width: size, height: size }} />
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current!.showModal() }, [])
  return <dialog ref={ref} aria-label={title} onClose={onClose} onPointerDown={e => { if (e.target === ref.current) ref.current!.close() }}><div className="sheet"><header><h2>{title}</h2><Button icon="close" label="Esc" onClick={() => ref.current!.close()} /></header>{children}</div></dialog>
}
