// Gestionnaire des téléchargements et paramètres.
import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { deleteStationData, listCache, readMeta, type StoredData } from '../lib/overpass'
import type { Station } from '../lib/stations'
import type { Settings } from '../lib/settings'
import { Segmented } from './ui'

const size = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} Mo` : `${Math.max(1, Math.round(bytes / 1024))} Ko`)
const TILE_CACHES = ['vectoriel', 'tuiles']

export function DataManager({ stations, version, onOpen }: { stations: Station[]; version: unknown; onOpen(id: string): void }) {
  const [rows, setRows] = useState<{ id: string; bytes: number; fetchedAt: number; offline: boolean }[] | null>(null)
  const [tiles, setTiles] = useState(0)
  const [used, setUsed] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const byStation = new Map<string, StoredData[]>()
        for (const entry of await listCache()) {
          const id = entry.key.split(':')[0]
          byStation.set(id, [...(byStation.get(id) ?? []), entry])
        }
        const next = await Promise.all([...byStation].map(async ([id, list]) => ({
          id,
          bytes: list.reduce((n, e) => n + e.bytes, 0),
          fetchedAt: Math.max(...list.map((e) => e.fetchedAt)),
          offline: !!(await readMeta(`offline:${id}`)),
        })))
        let count = 0
        if ('caches' in window) for (const name of TILE_CACHES) if (await caches.has(name)) count += (await (await caches.open(name)).keys()).length
        const estimate = await navigator.storage?.estimate?.()
        if (!active) return
        setRows(next.sort((a, b) => b.fetchedAt - a.fetchedAt))
        setTiles(count)
        setUsed(estimate?.usage ?? null)
      } catch (e) { if (active) setError((e as Error).message) }
    })()
    return () => { active = false }
  }, [tick, version])

  const remove = async (ids: string[]) => {
    try {
      for (const id of ids) await deleteStationData(id)
      setTick((t) => t + 1)
    } catch (e) { setError((e as Error).message) }
  }
  const name = (id: string) => stations.find((s) => s.id === id)?.name ?? id

  return (
    <section>
      <h3 className="font-semibold">Mes téléchargements</h3>
      {used !== null && <p className="text-sm text-slate-400">Espace utilisé par l’application : {size(used)}</p>}
      {error && <p className="text-sm text-corail">{error}</p>}
      <ul>
        {rows?.map((r) => (
          <li key={r.id} className="flex items-center gap-2 border-b border-white/8">
            <button onClick={() => onOpen(r.id)} className="min-h-14 min-w-0 flex-1 text-left">
              <strong className="chiffre block truncate text-lg">{name(r.id)}</strong>
              <span className="text-xs text-slate-400">{size(r.bytes)} · {new Date(r.fetchedAt).toLocaleDateString('fr-FR')} · {r.offline ? 'paquet hors ligne' : 'copie automatique'}</span>
            </button>
            <button onClick={() => void remove([r.id])} aria-label={`Supprimer ${name(r.id)}`} className="grid size-11 place-items-center rounded-full bg-white/10"><Trash2 size={17} /></button>
          </li>
        ))}
      </ul>
      {rows && !rows.length && <p className="py-2 text-sm text-slate-400">Aucune station enregistrée sur cet appareil.</p>}
      {!!rows?.length && <button onClick={() => confirm('Supprimer toutes les stations enregistrées ?') && void remove(rows.map((r) => r.id))} className="mt-2 min-h-11 w-full text-sm text-corail">Tout supprimer</button>}
      {tiles > 0 && <button onClick={() => void Promise.all(TILE_CACHES.map((n) => caches.delete(n))).then(() => setTick((t) => t + 1))} className="mt-1 min-h-11 w-full rounded-xl bg-white/10 text-sm">Vider les fonds de carte ({tiles} tuiles)</button>}
    </section>
  )
}

export function SettingsPanel({ settings, onChange }: { settings: Settings; onChange(patch: Partial<Settings>): void }) {
  const toggle = (label: string, key: 'relief' | 'weather') => (
    <label className="flex min-h-12 items-center justify-between gap-3">
      <span>{label}</span>
      <input type="checkbox" className="size-6 accent-sky-400" checked={settings[key]} onChange={(e) => onChange({ [key]: e.target.checked })} />
    </label>
  )
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Paramètres</h3>
      <p className="text-sm text-slate-400">Fond de carte</p>
      <Segmented<Settings['base']> label="Fond de carte par défaut" value={settings.base} onChange={(base) => onChange({ base })} options={[['hiver', 'Hiver'], ['satellite', 'Photo'], ['plan', 'Plan IGN']]} />
      <p className="text-sm text-slate-400">Difficulté maximale des itinéraires</p>
      <Segmented<Settings['level']> label="Difficulté maximale par défaut" value={settings.level} onChange={(level) => onChange({ level })} options={[['verte', 'Verte'], ['bleue', 'Bleue'], ['rouge', 'Rouge'], ['noire', 'Noire']]} />
      {toggle('Relief 3D', 'relief')}
      {toggle('Afficher la météo', 'weather')}
    </section>
  )
}
