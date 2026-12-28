// Une seule recherche : pistes, remontées, services et stations.
import { useState } from 'react'
import { ArrowLeft, Mountain, Search } from 'lucide-react'
import type { Station } from '../lib/stations'
import type { Domain, Lift, Piste, Poi } from '../lib/types'
import { searchPlaces } from '../lib/places'
import { Balise, fmt } from './ui'

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function SearchPanel({ domain, stations, onItem, onStation, onClose }: { domain: Domain | null; stations: Station[]; onItem(id: string): void; onStation(id: string): void; onClose(): void }) {
  const [q, setQ] = useState('')
  const found = q ? searchPlaces(domain, q, 30) : [...searchPlaces(domain, '', 1000).filter((x) => !('category' in x))].sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }))
  const matches = q ? stations.filter((s) => plain(s.name).includes(plain(q))).slice(0, 5) : []
  const sub = (x: Piste | Lift | Poi) => ('category' in x ? x.categoryLabel : x.kind === 'piste' ? `${fmt(x.lengthM)} m` : x.typeLabel)
  return (
    <div role="dialog" aria-label="Rechercher" className="monte absolute inset-0 z-40 flex flex-col bg-fond pt-[env(safe-area-inset-top)] lg:right-auto lg:w-[26rem]">
      <div className="flex items-center gap-2 p-3">
        <button onClick={onClose} aria-label="Retour" className="grid size-12 shrink-0 place-items-center rounded-full bg-puce"><ArrowLeft size={20} /></button>
        <label className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full bg-puce px-4">
          <Search size={18} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Piste, restaurant, station…" aria-label="Que cherchez-vous ?" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" className="min-w-0 flex-1 bg-transparent text-base outline-none" />
        </label>
      </div>
      <ul className="mx-3 mb-3 min-h-0 flex-1 overflow-y-auto pb-[max(1rem,env(safe-area-inset-bottom))] [&>li]:bg-carte [&>li+li]:border-t [&>li+li]:border-trait [&>li:first-child]:rounded-t-2xl [&>li:last-child]:rounded-b-2xl">
        {matches.map((s) => (
          <li key={s.id}><button onClick={() => onStation(s.id)} className="flex min-h-14 w-full items-center gap-3 px-3.5 text-left"><span className="grid size-7 place-items-center rounded-full bg-accent/20 text-accent"><Mountain size={16} /></span><strong className="chiffre flex-1 truncate text-lg">{s.name}</strong><span className="text-sm text-doux">Station</span></button></li>
        ))}
        {found.map((x) => (
          <li key={x.id}>
            <button onClick={() => onItem(x.id)} className="ligne flex min-h-14 w-full items-center gap-3 px-3.5 text-left">
              {'category' in x ? <span className="grid size-7 shrink-0 place-items-center rounded-full bg-puce">•</span> : x.kind === 'piste' ? <Balise difficulty={x.difficulty} /> : <span className="size-7 shrink-0 rounded-md border-[3px] border-white bg-slate-600" />}
              <strong className="chiffre min-w-0 flex-1 truncate text-lg">{x.name}</strong>
              <span className="shrink-0 text-sm text-doux">{sub(x)}</span>
            </button>
          </li>
        ))}
        {!found.length && !matches.length && <li className="py-6 text-center text-doux">{domain ? 'Rien ne correspond.' : 'La station charge encore…'}</li>}
      </ul>
    </div>
  )
}
