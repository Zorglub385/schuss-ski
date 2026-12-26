import { useEffect, useRef, useState, type ReactNode } from 'react'
import { DIFF_COLOR } from '../lib/analyze'
import type { Difficulty } from '../lib/types'

export const fmt = (n: number, d = 0) => n.toLocaleString('fr-FR', { maximumFractionDigits: d, minimumFractionDigits: d })

export function Count({ to, digits = 0 }: { to: number; digits?: number }) {
  const [v, setV] = useState(0)
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return setV(to)
    let id = 0
    let t0 = 0
    const step = (t: number) => {
      t0 ||= t
      const k = Math.min(1, (t - t0) / 900)
      setV(to * (1 - (1 - k) ** 3))
      if (k < 1) id = requestAnimationFrame(step)
    }
    id = requestAnimationFrame(step)
    return () => cancelAnimationFrame(id)
  }, [to])
  return <>{fmt(v, digits)}</>
}

/** La balise de piste, repère visuel de l'application. */
export function Balise({ difficulty, size = 28 }: { difficulty: Difficulty; size?: number }) {
  return (
    <span
      className="inline-block shrink-0 rounded-full border-[3px] border-white"
      style={{ width: size, height: size, background: DIFF_COLOR[difficulty] }}
      role="img"
      aria-label={`piste ${difficulty}`}
    />
  )
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange(v: T): void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-xl bg-white/8 p-1">
      {options.map(([v, text]) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`min-h-10 flex-1 rounded-lg px-2 text-sm font-semibold ${value === v ? 'bg-glace text-ardoise' : 'text-slate-300'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** Feuille glissante sur téléphone, panneau latéral sur grand écran. */
export function Sheet({ children, size, onSize, header, onClose }: { children: ReactNode; size: 'peek' | 'full'; onSize(s: 'peek' | 'full'): void; header: ReactNode; onClose(): void }) {
  const start = useRef<number | null>(null)
  return (
    <section className={`sheet ${size === 'full' ? 'sheet-full' : 'sheet-peek'}`}>
      <div
        className="shrink-0 touch-none px-4 pb-3"
        onPointerDown={(e) => (start.current = e.clientY)}
        onPointerUp={(e) => {
          if (start.current === null) return
          const dy = e.clientY - start.current
          start.current = null
          if (dy < -30) onSize('full')
          else if (dy > 30) size === 'full' ? onSize('peek') : onClose()
        }}
      >
        <button className="mx-auto block h-7 w-24 lg:invisible" onClick={() => onSize(size === 'full' ? 'peek' : 'full')} aria-label={size === 'full' ? 'Réduire' : 'Agrandir'}>
          <span className="mx-auto block h-1.5 w-12 rounded-full bg-white/30" />
        </button>
        {header}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-6">{children}</div>
    </section>
  )
}
