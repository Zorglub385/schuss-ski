import { useState } from 'react'
import { Search, Star, X, LocateFixed } from 'lucide-react'
import type { Station } from '../lib/stations'
import type { LngLat } from '../lib/types'
import { meters } from '../lib/skiroute'

const COUNTRY = { FR: 'France', AD: 'Andorre', ES: 'Espagne' } as const
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

interface Props {
  stations: Station[]
  current: string
  favorites: string[]
  position: LngLat | null
  onPick(id: string): void
  onFavorite(id: string): void
  onLocate(): void
  onClose(): void
}

export function StationPicker({ stations, current, favorites, position, onPick, onFavorite, onLocate, onClose }: Props) {
  const [q, setQ] = useState('')
  const distance = (s: Station) => (position && s.center ? meters(position, s.center) : null)
  const found = stations.filter((s) => plain(s.name).includes(plain(q)))
  const groups: [string, Station[]][] = position && !q
    ? [['Les plus proches', [...found].sort((a, b) => (distance(a) ?? 0) - (distance(b) ?? 0))]]
    : [
        ['Favoris', found.filter((s) => favorites.includes(s.id))],
        ...(Object.entries(COUNTRY) as [Station['country'], string][]).map(([c, label]): [string, Station[]] => [label, found.filter((s) => s.country === c && !favorites.includes(s.id))]),
      ]
  return (
    <div role="dialog" aria-label="Choisir une station" className="monte absolute inset-0 z-40 flex flex-col bg-fond pt-[env(safe-area-inset-top)] lg:right-auto lg:w-[26rem] lg:border-r lg:border-trait">
      <h1 className="titre px-4 pt-3">Stations</h1>
      <div className="flex items-center gap-2 p-3">
        <label className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full bg-puce px-4">
          <Search size={18} />
          <input autoFocus={matchMedia('(pointer: fine)').matches} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && found[0] && onPick(found[0].id)} placeholder={`Chercher parmi ${stations.length} stations`} aria-label="Chercher une station" className="min-w-0 flex-1 bg-transparent text-base outline-none" />
        </label>
        <button onClick={onClose} aria-label="Fermer" className="grid size-12 shrink-0 place-items-center rounded-full bg-puce"><X size={20} /></button>
      </div>
      {!position && <button onClick={onLocate} className="mx-3 mb-2 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-puce text-sm font-semibold"><LocateFixed size={17} /> Trier par distance</button>}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {groups.filter(([, list]) => list.length).map(([title, list]) => (
          <section key={title}>
            <h2 className="px-1 pb-1.5 pt-4 text-sm font-semibold text-doux">{title}</h2>
            <ul className="groupe">
              {list.map((s) => (
                <li key={s.id} className="flex items-center">
                  <button onClick={() => onPick(s.id)} className="ligne flex min-h-14 min-w-0 flex-1 items-center justify-between gap-3 pl-4 text-left">
                    <span className={`chiffre truncate text-lg ${s.id === current ? 'text-accent' : ''}`}>{s.name}</span>
                    <span className="shrink-0 text-sm text-doux">{distance(s) !== null ? `${Math.round(distance(s)! / 1000)} km` : s.nordic ? 'ski de fond' : ''}</span>
                  </button>
                  <button onClick={() => onFavorite(s.id)} aria-label={`Favori : ${s.name}`} aria-pressed={favorites.includes(s.id)} className="grid size-11 shrink-0 place-items-center">
                    <Star size={18} className={favorites.includes(s.id) ? 'fill-jaune text-jaune' : 'text-doux'} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {!found.length && <p className="py-6 text-center text-doux">Aucune station ne correspond.</p>}
      </div>
    </div>
  )
}
