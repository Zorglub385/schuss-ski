import { useState } from 'react'
import { ArrowUpDown, LocateFixed, MapPin, Share2 } from 'lucide-react'
import type { Domain } from '../lib/types'
import type { RouteResult } from '../lib/navigation'
import type { Level, SkiRoute } from '../lib/skiroute'
import { placeOf, searchPlaces, type Place } from '../lib/places'
import { Segmented } from './ui'

export type End = 'from' | 'to'
interface Props {
  domain: Domain | null
  from: Place | null
  to: Place | null
  travel: 'ski' | 'pied'
  level: Level
  ski: SkiRoute | null
  foot: RouteResult | null
  message: string
  onPlace(end: End, place: Place | null): void
  onMe(end: End): void
  onPickOnMap(end: End): void
  onSwap(): void
  onTravel(v: 'ski' | 'pied'): void
  onLevel(v: Level): void
  onShare(): void
}

export function Planner(props: Props) {
  const { domain, from, to, travel, ski, foot } = props
  const [editing, setEditing] = useState<End | null>(null)
  const [q, setQ] = useState('')
  const field = (end: End, place: Place | null) => (
    <button onClick={() => { setEditing(editing === end ? null : end); setQ('') }} aria-expanded={editing === end} className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left ${editing === end ? 'bg-glace/20' : 'bg-white/10'}`}>
      <span className={`size-3 shrink-0 rounded-full ${end === 'from' ? 'bg-vert' : 'bg-corail'}`} />
      <span className={`truncate ${place ? 'font-semibold' : 'text-slate-400'}`}>{place?.name ?? (end === 'from' ? 'Choisir le départ' : 'Choisir l’arrivée')}</span>
    </button>
  )
  const choose = (place: Place | null) => { if (editing && place) props.onPlace(editing, place); setEditing(null) }
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1 space-y-1.5">{field('from', from)}{field('to', to)}</div>
        <button onClick={props.onSwap} aria-label="Inverser départ et arrivée" className="grid size-11 shrink-0 place-items-center rounded-full bg-white/10"><ArrowUpDown size={18} /></button>
      </div>

      {editing ? (
        <div>
          <div className="flex gap-2">
            <button onClick={() => { props.onMe(editing); setEditing(null) }} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold"><LocateFixed size={16} /> Ma position</button>
            <button onClick={() => { props.onPickOnMap(editing); setEditing(null) }} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold"><MapPin size={16} /> Sur la carte</button>
          </div>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Piste, remontée, restaurant, parking…" aria-label="Chercher un lieu" className="mt-2 h-12 w-full rounded-xl bg-white/10 px-4 text-base outline-glace" />
          <ul>
            {searchPlaces(domain, q).map((item) => (
              <li key={item.id}>
                <button onClick={() => choose(placeOf(item))} className="flex min-h-12 w-full items-center justify-between gap-3 border-b border-white/8 text-left">
                  <span className="chiffre truncate text-lg">{item.name}</span>
                  <span className="shrink-0 text-xs text-slate-400">{'category' in item ? item.categoryLabel : item.kind === 'piste' ? `Piste ${item.difficulty}` : item.typeLabel}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          <Segmented<'ski' | 'pied'> label="Mode" value={travel} onChange={props.onTravel} options={[['ski', 'À ski'], ['pied', 'À pied']]} />
          {travel === 'ski' && <Segmented<Level> label="Difficulté maximale" value={props.level} onChange={props.onLevel} options={[['verte', 'Verte'], ['bleue', 'Bleue'], ['rouge', 'Rouge'], ['noire', 'Noire']]} />}
          {props.message && <p role="status" className="rounded-xl bg-amber-400/15 p-3 text-sm text-amber-100">{props.message}</p>}
          {!from || !to ? <p className="text-sm text-slate-400">Choisissez deux lieux, ou touchez n’importe quel point de la carte.</p> : null}
          {ski && (
            <div className="rounded-xl bg-white/10 p-3 text-sm">
              <strong className="chiffre text-xl">{Math.max(1, Math.round(ski.durationMin))} min · {ski.distanceKm.toFixed(1)} km</strong>
              <ol className="mt-2 list-decimal space-y-2 pl-5">{ski.steps.map((s, i) => <li key={i} className={s.mode === 'walk' ? 'text-amber-200' : ''}>{s.instruction}</li>)}</ol>
              {ski.warnings.map((w) => <p key={w} className="mt-2 text-xs text-slate-400">{w}</p>)}
            </div>
          )}
          {foot && (
            <div className="rounded-xl bg-white/10 p-3 text-sm">
              <strong className="chiffre text-xl">{Math.round(foot.durationMin)} min · {foot.distanceKm.toFixed(1)} km à pied</strong>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-300">{foot.instructions.slice(0, 8).map((x, i) => <li key={i}>{x}</li>)}</ol>
              <p className="mt-2 text-xs text-slate-500">{foot.source === 'local-osm' ? 'Calculé sur l’appareil avec les chemins OSM.' : 'Calculé par Valhalla sur le réseau OpenStreetMap.'} Indicatif.</p>
            </div>
          )}
          {from && to && <button onClick={props.onShare} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold"><Share2 size={16} /> Partager cet itinéraire</button>}
        </>
      )}
    </div>
  )
}
