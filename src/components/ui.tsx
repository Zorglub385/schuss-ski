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
  const index = options.findIndex(([v]) => v === value)
  return (
    <div role="radiogroup" aria-label={label} className="relative flex rounded-xl bg-puce p-[3px]">
      {index >= 0 && <span aria-hidden className="absolute inset-y-[3px] left-[3px] rounded-[0.6rem] bg-carte shadow-sm ring-1 ring-trait transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]" style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${index * 100}%)` }} />}
      {options.map(([v, text]) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`relative min-h-9 flex-1 rounded-[0.6rem] px-1 text-sm ${value === v ? 'font-semibold text-texte' : 'text-doux'}`}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** Feuille glissante sur téléphone, panneau latéral sur grand écran. Elle suit le doigt, puis se cale. */
export function Sheet({ children, size, onSize, header, onClose }: { children: ReactNode; size: 'peek' | 'full'; onSize(s: 'peek' | 'full'): void; header: ReactNode; onClose(): void }) {
  const box = useRef<HTMLElement>(null)
  const drag = useRef<{ id: number; x: number; y: number; from: number; lastY: number; lastT: number; speed: number; active: boolean } | null>(null)
  const dragged = useRef(false)

  // feuille ouverte : tirer le contenu vers le bas, quand il est déjà en haut, la replie (comme sur iPhone)
  const body = useRef<HTMLDivElement>(null)
  const fold = useRef(onSize)
  fold.current = onSize
  useEffect(() => {
    const el = body.current
    if (!el || size !== 'full') return
    let start: { x: number; y: number } | null = null
    let pull = 0
    const begin = (e: TouchEvent) => { pull = 0; start = innerWidth < 1024 && e.touches.length === 1 && el.scrollTop <= 0 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null }
    const drag = (e: TouchEvent) => {
      if (!start) return
      const dy = e.touches[0].clientY - start.y
      if (!pull && (dy < 8 || dy < Math.abs(e.touches[0].clientX - start.x))) { if (dy < -8) start = null; return }
      e.preventDefault()
      pull = Math.max(1, dy)
      box.current!.classList.add('glisse')
      box.current!.style.transform = `translateY(${pull}px)`
    }
    const end = () => {
      if (!start) return
      start = null
      box.current!.classList.remove('glisse')
      box.current!.style.transform = ''
      if (pull > 90) fold.current('peek')
    }
    el.addEventListener('touchstart', begin, { passive: true })
    el.addEventListener('touchmove', drag, { passive: false })
    el.addEventListener('touchend', end)
    el.addEventListener('touchcancel', end)
    return () => { el.removeEventListener('touchstart', begin); el.removeEventListener('touchmove', drag); el.removeEventListener('touchend', end); el.removeEventListener('touchcancel', end) }
  }, [size])

  const down = (e: React.PointerEvent, fromBody: boolean) => {
    if (innerWidth >= 1024 || !e.isPrimary || (fromBody && size === 'full')) return
    const from = new DOMMatrix(getComputedStyle(box.current!).transform).m42
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from, lastY: e.clientY, lastT: e.timeStamp, speed: 0, active: false }
    dragged.current = false
  }
  const move = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const dy = e.clientY - d.y
    if (!d.active) {
      // un appui ou un glissement horizontal (profil, puces) n'est pas un geste de feuille
      if (Math.abs(dy) < 8 || Math.abs(dy) < Math.abs(e.clientX - d.x)) return
      d.active = dragged.current = true
      box.current!.setPointerCapture(d.id)
      box.current!.classList.add('glisse')
    }
    d.speed = (e.clientY - d.lastY) / Math.max(1, e.timeStamp - d.lastT)
    d.lastY = e.clientY
    d.lastT = e.timeStamp
    const y = d.from + dy
    box.current!.style.transform = `translateY(${y < 0 ? y / 4 : y}px)`
  }
  const up = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    if (!d.active) return
    const el = box.current!
    const peek = el.offsetHeight - innerHeight * 0.44
    const y = d.from + e.clientY - d.y + d.speed * 180 // on prolonge l'élan du doigt
    el.classList.remove('glisse')
    el.style.transform = ''
    if (y < peek / 2) onSize('full')
    else if (y > peek + innerHeight * 0.14) onClose()
    else onSize('peek')
  }

  return (
    <section
      ref={box}
      className={`sheet ${size === 'full' ? 'sheet-full' : 'sheet-peek'}`}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onClickCapture={(e) => { if (dragged.current) { e.stopPropagation(); e.preventDefault(); dragged.current = false } }}
      onAnimationEnd={(e) => { if (e.target === box.current) box.current!.style.animation = 'none' }}
      onFocusCapture={(e) => { if (size === 'peek' && e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') onSize('full') }}
    >
      <div className="shrink-0 touch-none px-4 pb-3" onPointerDown={(e) => down(e, false)}>
        <button className="mx-auto block h-6 w-24 lg:invisible" onClick={() => onSize(size === 'full' ? 'peek' : 'full')} aria-label={size === 'full' ? 'Réduire' : 'Agrandir'}>
          <span className="mx-auto block h-[5px] w-10 rounded-full bg-doux/35" />
        </button>
        {header}
      </div>
      <div ref={body} className="sheet-corps min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8" onPointerDown={(e) => down(e, true)}>{children}</div>
    </section>
  )
}
