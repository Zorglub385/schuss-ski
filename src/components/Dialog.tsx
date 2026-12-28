// Fenêtres et interrupteurs maison : aucune boîte de dialogue du navigateur.
import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    box.current?.focus()
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('keydown', key); before?.focus?.() }
  }, [])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ardoise/50 p-2 sm:items-center" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="monte max-h-[85dvh] w-full max-w-sm overflow-y-auto rounded-[2rem] bg-fond p-5 shadow-2xl pb-[max(1.25rem,env(safe-area-inset-bottom))] outline-none">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="titre !text-[1.65rem]">{title}</h2>
          <button onClick={onClose} aria-label="Fermer" className="grid size-10 shrink-0 place-items-center rounded-full bg-puce"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

export const PRIMARY = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-accent font-semibold text-sur-accent'
export const SECONDARY = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-puce font-semibold'

export function Switch({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <button role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex min-h-12 w-full items-center justify-between gap-3 text-left">
      <span>{label}{hint && <span className="block text-xs text-doux">{hint}</span>}</span>
      <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${checked ? 'bg-vert' : 'bg-doux/35'}`}>
        <span className={`absolute top-1 size-5 rounded-full bg-white shadow transition-[left] duration-300 ${checked ? 'left-6' : 'left-1'}`} />
      </span>
    </button>
  )
}
