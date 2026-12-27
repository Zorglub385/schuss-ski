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
  bbox?: [number, number, number, number] // emprise calculée par le robot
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

export const query = ([s, w, n, e]: number[], nordic = false) => `[out:json][timeout:90];
(
${nordic ? `  way["piste:type"="nordic"](${s},${w},${n},${e});\n  relation["piste:type"="nordic"](${s},${w},${n},${e});\n` : ''}  way["piste:type"="downhill"](${s},${w},${n},${e});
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

const RETRY_STATUS = [408, 429, 500, 502, 503, 504]
export const RETRY_DELAYS_MS = [0, 3000, 8000]

export interface ScanOptions {
  nordic?: boolean
  onRetry?: (attempt: number, reason: string) => void
  delays?: number[]
}

/** Essaie chaque serveur, puis recommence après une pause tant que l'erreur est passagère (504, 429…). */
export async function scan(bbox: number[], options: ScanOptions = {}): Promise<OsmData> {
  const body = new URLSearchParams({ data: query(bbox, options.nordic) })
  const delays = options.delays ?? RETRY_DELAYS_MS
  let last = 'aucune réponse'
  for (let round = 0; round < delays.length; round++) {
    if (round) {
      options.onRetry?.(round + 1, last)
      await new Promise((ok) => setTimeout(ok, delays[round]))
    }
    let retry = false
    for (const server of SERVERS) {
      try {
        const response = await fetch(server, { method: 'POST', body, signal: AbortSignal.timeout(100_000) })
        if (!response.ok) {
          last = `HTTP ${response.status}`
          retry ||= RETRY_STATUS.includes(response.status)
          continue
        }
        const json = await response.json()
        // Overpass répond parfois 200 avec une erreur d'exécution et des données partielles
        if (/runtime error|timed out|out of memory/i.test(json.remark ?? '')) { last = 'serveur surchargé'; retry = true; continue }
        if (!Array.isArray(json.elements)) { last = 'réponse illisible'; retry = true; continue }
        return { elements: json.elements, fetchedAt: Date.now() }
      } catch (error) {
        last = (error as Error).message
        retry = true
      }
    }
    if (!retry || (typeof navigator !== 'undefined' && navigator.onLine === false)) break
  }
  throw new Error(`OpenStreetMap ne répond pas pour le moment (${last}).`)
}

const DB_NAME = 'schuss'
const LEGACY_DB_NAME = 'slope-ui' // nom avant le renommage en Schuss
const STORES = ['osm', 'meta'] as const

function open(name: string): Promise<IDBDatabase> {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(name, 2)
    r.onupgradeneeded = () => {
      for (const store of STORES) if (!r.result.objectStoreNames.contains(store)) r.result.createObjectStore(store)
    }
    r.onsuccess = () => ok(r.result)
    r.onerror = () => ko(r.error)
    r.onblocked = () => ko(new Error('La base locale est bloquée par un autre onglet. Fermez les autres onglets Schuss puis réessayez.'))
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

export interface StoredData { key: string; bytes: number; fetchedAt: number; elements: number }

export async function listCache(): Promise<StoredData[]> {
  const d = await db()
  try {
    const store = d.transaction('osm').objectStore('osm')
    const [keys, values] = await Promise.all([value(store.getAllKeys()), value(store.getAll() as IDBRequest<OsmData[]>)])
    return keys.map((key, i) => ({ key: String(key), bytes: new TextEncoder().encode(JSON.stringify(values[i])).byteLength, fetchedAt: values[i]?.fetchedAt ?? 0, elements: values[i]?.elements?.length ?? 0 }))
  } finally { d.close() }
}

/** Supprime toutes les données enregistrées d'une station. */
export async function deleteStationData(stationId: string) {
  const d = await db()
  try {
    const tx = d.transaction(['osm', 'meta'], 'readwrite')
    for (const key of [stationId, `${stationId}:v2`, `${stationId}:offline-v3`]) tx.objectStore('osm').delete(key)
    tx.objectStore('meta').delete(`offline:${stationId}`)
    await done(tx)
  } finally { d.close() }
}
