// Gestionnaire des téléchargements. Les tailles sont mesurées sur ce qui est réellement enregistré.
import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { deleteStationData, listCache, readMeta, type StoredData } from '../lib/overpass'
import type { Station } from '../lib/stations'
import { Dialog, SECONDARY } from './Dialog'

const size = (bytes: number) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} Mo` : bytes ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : '0 Ko')
const TILE_CACHES = ['vectoriel', 'tuiles']

async function cacheBytes(match: (name: string) => boolean) {
  if (!('caches' in window)) return 0
  let total = 0
  for (const name of (await caches.keys()).filter(match)) {
    const cache = await caches.open(name)
    for (const request of await cache.keys()) total += (await (await cache.match(request))?.blob())?.size ?? 0
  }
  return total
}

export function DataManager({ stations, version, onOpen, onDeleted }: { stations: Station[]; version: unknown; onOpen(id: string): void; onDeleted(ids: string[]): void }) {
  const [rows, setRows] = useState<{ id: string; bytes: number; fetchedAt: number; offline: boolean }[] | null>(null)
  const [tiles, setTiles] = useState(0)
  const [app, setApp] = useState(0)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)
  const [confirming, setConfirming] = useState<'stations' | 'tiles' | null>(null)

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
        const [tileBytes, appBytes] = await Promise.all([cacheBytes((n) => TILE_CACHES.includes(n)), cacheBytes((n) => n.includes('precache'))])
        if (!active) return
        setRows(next.sort((a, b) => b.fetchedAt - a.fetchedAt))
        setTiles(tileBytes)
        setApp(appBytes)
      } catch (e) { if (active) setError((e as Error).message) }
    })()
    return () => { active = false }
  }, [tick, version])

  const remove = async (ids: string[]) => {
    try {
      for (const id of ids) await deleteStationData(id)
      onDeleted(ids)
      setTick((t) => t + 1)
    } catch (e) { setError((e as Error).message) }
  }
  const clearTiles = () => void Promise.all(TILE_CACHES.map((n) => caches.delete(n))).then(() => setTick((t) => t + 1))
  const name = (id: string) => stations.find((s) => s.id === id)?.name ?? id
  const data = rows?.reduce((n, r) => n + r.bytes, 0) ?? 0

  return (
    <div>
      {error && <p className="text-sm text-corail">{error}</p>}
      <dl className="grid grid-cols-3 gap-2 text-center">
        {([['Stations', data], ['Fonds de carte', tiles], ['Application', app]] as const).map(([label, bytes]) => (
          <div key={label} className="rounded-xl bg-white/7 p-2"><dd className="chiffre text-xl">{rows ? size(bytes) : '…'}</dd><dt className="text-xs text-slate-400">{label}</dt></div>
        ))}
      </dl>
      <ul>
        {rows?.map((r) => (
          <li key={r.id} className="flex items-center gap-2 border-b border-white/8">
            <button onClick={() => onOpen(r.id)} className="min-h-14 min-w-0 flex-1 text-left">
              <strong className="chiffre block truncate text-lg">{name(r.id)}</strong>
              <span className="text-xs text-slate-400">{size(r.bytes)} · {new Date(r.fetchedAt).toLocaleDateString('fr-FR')} · {r.offline ? 'hors ligne' : 'consultée'}</span>
            </button>
            <button onClick={() => void remove([r.id])} aria-label={`Supprimer ${name(r.id)}`} className="grid size-11 place-items-center rounded-full bg-white/10"><Trash2 size={17} /></button>
          </li>
        ))}
      </ul>
      {rows && !rows.length && <p className="py-2 text-sm text-slate-400">Aucune station enregistrée.</p>}
      {!!rows?.length && <button onClick={() => setConfirming('stations')} className="mt-2 min-h-11 w-full text-sm text-corail">Supprimer toutes les stations</button>}
      {tiles > 0 && <button onClick={() => setConfirming('tiles')} className={`mt-1 text-sm ${SECONDARY}`}>Vider les fonds de carte</button>}
      {confirming && (
        <Dialog title={confirming === 'tiles' ? 'Vider les fonds de carte ?' : 'Supprimer toutes les stations ?'} onClose={() => setConfirming(null)}>
          <p className="text-sm text-slate-300">{confirming === 'tiles' ? 'Ils seront retéléchargés à la prochaine consultation.' : 'Elles ne seront plus disponibles sans réseau.'}</p>
          <button onClick={() => { if (confirming === 'tiles') clearTiles(); else void remove(rows!.map((r) => r.id)); setConfirming(null) }} className="mt-4 min-h-12 w-full rounded-2xl bg-corail font-semibold text-white">Supprimer</button>
          <button onClick={() => setConfirming(null)} className={`mt-2 ${SECONDARY}`}>Annuler</button>
        </Dialog>
      )}
    </div>
  )
}
