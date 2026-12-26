// Collecte OSM : pistes, remontées, services et réseau piéton local.
import { isInsidePolygon } from './geo'
import type { LngLat } from './types'

export interface OsmElement {
  type: 'node' | 'way' | 'relation'
  id: number
  tags?: Record<string, string>
  geometry?: ({ lat: number; lon: number } | null)[]
  center?: { lat: number; lon: number }
  nodes?: number[]
  members?: { type: string; ref: number; role: string; geometry?: ({ lat: number; lon: number } | null)[] }[]
  lat?: number
  lon?: number
}
export interface OsmData {
  elements: OsmElement[]
  fetchedAt: number
  boundary?: LngLat[] // limite figée d'un paquet hors ligne
}

const SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]

/** Réduit les données au contenu de la limite de station (paquet hors ligne). */
export function clipToBoundary(data: OsmData, polygon: LngLat[]): OsmData {
  const inside = (p: { lat: number; lon: number } | null | undefined) => !!p && isInsidePolygon([p.lon, p.lat], polygon)
  const touches = (el: OsmElement) =>
    inside(el.type === 'node' && el.lat !== undefined ? { lat: el.lat, lon: el.lon! } : el.center) ||
    !!el.geometry?.some(inside) ||
    !!el.members?.some((m) => m.geometry?.some(inside))
  const kept = new Set(data.elements.filter(touches))
  const refs = new Set<number>()
  const memberWays = new Set<number>()
  for (const el of kept) {
    for (const m of el.members ?? []) if (m.type === 'way') memberWays.add(m.ref)
    for (const n of el.nodes ?? []) refs.add(n)
  }
  return {
    fetchedAt: data.fetchedAt,
    elements: data.elements.filter((el) => kept.has(el) || (el.type === 'way' && memberWays.has(el.id)) || (el.type === 'node' && refs.has(el.id))),
  }
}

export const query = ([s, w, n, e]: number[]) => `[out:json][timeout:90];
(
  way["piste:type"="downhill"](${s},${w},${n},${e});
  relation["piste:type"="downhill"](${s},${w},${n},${e});
  way["piste:type"="connection"](${s},${w},${n},${e});
  way["aerialway"](${s},${w},${n},${e});
  way["abandoned:aerialway"](${s},${w},${n},${e});
  way["disused:aerialway"](${s},${w},${n},${e});
  way["removed:aerialway"](${s},${w},${n},${e});
  way["razed:aerialway"](${s},${w},${n},${e});
  way["destroyed:aerialway"](${s},${w},${n},${e});
  node["amenity"~"^(restaurant|cafe|fast_food|food_court|bar|pub|toilets|drinking_water|parking|parking_entrance|shelter|pharmacy|first_aid|hospital|clinic|doctors|dentist|fire_station|charging_station|bicycle_rental|locker|shower|fountain|bus_station|post_box|bench)$"](${s},${w},${n},${e});
  way["amenity"~"^(restaurant|cafe|fast_food|food_court|bar|pub|toilets|drinking_water|parking|parking_entrance|shelter|pharmacy|first_aid|hospital|clinic|doctors|dentist|fire_station|charging_station|bicycle_rental|locker|shower|fountain|bus_station|bench)$"](${s},${w},${n},${e});
  relation["amenity"~"^(restaurant|cafe|fast_food|food_court|bar|pub|toilets|drinking_water|parking|parking_entrance|shelter|pharmacy|first_aid|hospital|clinic|doctors|dentist|fire_station|charging_station|bicycle_rental|locker|shower|fountain|bus_station|bench)$"](${s},${w},${n},${e});
  node["tourism"~"^(information|hotel|guest_house|alpine_hut|viewpoint|picnic_site|hostel|chalet)$"](${s},${w},${n},${e});
  way["tourism"~"^(information|hotel|guest_house|alpine_hut|viewpoint|picnic_site|hostel|chalet)$"](${s},${w},${n},${e});
  relation["tourism"~"^(information|hotel|guest_house|alpine_hut|viewpoint|picnic_site|hostel|chalet)$"](${s},${w},${n},${e});
  node["shop"](${s},${w},${n},${e});
  node["aerialway"="station"](${s},${w},${n},${e});
  node["emergency"](${s},${w},${n},${e});
  way["shop"](${s},${w},${n},${e});
  relation["shop"](${s},${w},${n},${e});
  way["aerialway"="station"](${s},${w},${n},${e});
  way["emergency"](${s},${w},${n},${e});
  relation["emergency"](${s},${w},${n},${e});
  node["leisure"~"^(picnic_table|playground|sports_centre)$"](${s},${w},${n},${e});
  way["leisure"~"^(picnic_table|playground|sports_centre)$"](${s},${w},${n},${e});
  relation["leisure"~"^(picnic_table|playground|sports_centre)$"](${s},${w},${n},${e});
  node["public_transport"~"^(platform|stop_position|station)$"](${s},${w},${n},${e});
  way["public_transport"~"^(platform|stop_position|station)$"](${s},${w},${n},${e});
  way["highway"~"^(path|footway|steps|track|pedestrian|cycleway|service|living_street|residential)$"](${s},${w},${n},${e});
  node["highway"="bus_stop"](${s},${w},${n},${e});
  way["highway"="bus_stop"](${s},${w},${n},${e});
  node["railway"~"^(station|halt|tram_stop)$"](${s},${w},${n},${e});
  way["railway"~"^(station|halt|tram_stop)$"](${s},${w},${n},${e});
  relation["public_transport"~"^(station|stop_area)$"](${s},${w},${n},${e});
  node["information"](${s},${w},${n},${e});
  way["information"](${s},${w},${n},${e});
  node["natural"~"^(peak|saddle|spring|cave_entrance)$"](${s},${w},${n},${e});
  way["natural"~"^(peak|saddle|spring|cave_entrance)$"](${s},${w},${n},${e});
  node["man_made"~"^(water_tap|water_well)$"](${s},${w},${n},${e});
  way["man_made"~"^(water_tap|water_well)$"](${s},${w},${n},${e});
);
(._;>;);
out body geom;`

export async function scan(bbox: number[]): Promise<OsmData> {
  let last: unknown
  for (const url of SERVERS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: new URLSearchParams({ data: query(bbox) }),
        signal: AbortSignal.timeout(60000),
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const json = await res.json()
      if (!Array.isArray(json.elements) || !json.elements.length) throw new Error('réponse vide')
      return { elements: json.elements, fetchedAt: Date.now() }
    } catch (err) {
      last = err
    }
  }
  throw new Error(`Aucun serveur OpenStreetMap n’a répondu (${(last as Error)?.message ?? 'erreur inconnue'}).`)
}

const DB_NAME = 'slope-ui'
const LEGACY_DB_NAME = 'pisteaudit' // nom avant le renommage en Slope UI
const STORES = ['osm', 'meta'] as const

function open(name: string): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(name, 2)
    r.onupgradeneeded = () => {
      for (const store of STORES) if (!r.result.objectStoreNames.contains(store)) r.result.createObjectStore(store)
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => ko(r.error)
    r.onblocked = () => ko(new Error('La base locale est bloquée par un autre onglet. Fermez les autres onglets Slope UI puis réessayez.'))
  })
}

/** Ouvre l'ancienne base seulement si elle existe (sans la créer). */
function openLegacy(): Promise<IDBDatabase | null> {
  return new Promise((ok) => {
    const r = indexedDB.open(LEGACY_DB_NAME)
    r.onupgradeneeded = () => r.transaction!.abort()
    r.onsuccess = () => ok(r.result)
    r.onerror = (event) => { event.preventDefault(); ok(null) }
  })
}

const done = (tx: IDBTransaction) => new Promise<void>((ok, ko) => { tx.oncomplete = () => ok(); tx.onabort = () => ko(tx.error) })
const value = <T>(r: IDBRequest<T>) => new Promise<T>((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error) })

/** Copie les données de l'ancienne base, une seule fois, sans écraser les nouvelles ni supprimer les anciennes. */
async function migrate() {
  const target = await open(DB_NAME)
  try {
    if (await value(target.transaction('meta').objectStore('meta').get('migrated'))) return
    const legacy = await openLegacy()
    if (legacy) {
      try {
        for (const store of STORES) {
          if (!legacy.objectStoreNames.contains(store)) continue
          const source = legacy.transaction(store).objectStore(store)
          const [keys, values] = await Promise.all([value(source.getAllKeys()), value(source.getAll())])
          const tx = target.transaction(store, 'readwrite')
          const out = tx.objectStore(store)
          const existing = new Set((await value(out.getAllKeys())).map(String))
          keys.forEach((key, i) => { if (!existing.has(String(key))) out.put(values[i], key) })
          await done(tx)
        }
      } finally { legacy.close() }
    }
    const tx = target.transaction('meta', 'readwrite')
    tx.objectStore('meta').put(true, 'migrated')
    await done(tx)
  } finally { target.close() }
}

let migration: Promise<void> | undefined
async function db(): Promise<IDBDatabase> {
  // un échec de migration n'empêche pas l'application de fonctionner : nouvel essai au prochain lancement
  await (migration ??= migrate().catch(() => undefined))
  return open(DB_NAME)
}
export async function readCache(id: string): Promise<OsmData | undefined> {
  try {
    const d = await db()
    return await new Promise((ok) => {
      const r = d.transaction('osm').objectStore('osm').get(id)
      r.onsuccess = () => { d.close(); ok(r.result) }
      r.onerror = () => { d.close(); ok(undefined) }
    })
  } catch { return undefined }
}
export async function writeCache(id: string, data: OsmData, signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Opération annulée.', 'AbortError')
  const d = await db()
  if (signal?.aborted) { d.close(); throw new DOMException('Opération annulée.', 'AbortError') }
  await new Promise<void>((ok, ko) => {
    const tx = d.transaction('osm', 'readwrite')
    const abort = () => { try { tx.abort() } catch { /* transaction déjà terminée */ } }
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    else tx.objectStore('osm').put(data, id)
    tx.oncomplete = () => { signal?.removeEventListener('abort', abort); d.close(); ok() }
    tx.onerror = () => { signal?.removeEventListener('abort', abort); d.close(); ko(tx.error) }
    tx.onabort = () => { signal?.removeEventListener('abort', abort); d.close(); ko(signal?.aborted ? new DOMException('Opération annulée.', 'AbortError') : tx.error) }
  })
}

export async function saveMeta(key: string, value: unknown) {
  try {
    const d = await db()
    await new Promise<void>((ok, ko) => {
      const tx = d.transaction('meta', 'readwrite')
      tx.objectStore('meta').put(value, key)
      tx.oncomplete = () => { d.close(); ok() }
      tx.onerror = () => { d.close(); ko(tx.error) }
      tx.onabort = () => { d.close(); ko(tx.error) }
    })
  } catch (error) { throw error }
}

export async function readMeta<T>(key: string): Promise<T | undefined> {
  try {
    const d = await db()
    return await new Promise((ok) => {
      const r = d.transaction('meta').objectStore('meta').get(key)
      r.onsuccess = () => { d.close(); ok(r.result as T | undefined) }
      r.onerror = () => { d.close(); ok(undefined) }
    })
  } catch { return undefined }
}
