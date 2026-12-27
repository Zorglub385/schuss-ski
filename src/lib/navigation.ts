import type { LngLat } from './types'
import type { OsmData } from './overpass'

export interface RouteResult {
  coordinates: LngLat[]
  distanceKm: number
  durationMin: number
  instructions: string[]
  source: 'local-osm' | 'valhalla'
}

function decodePolyline6(encoded: string): LngLat[] {
  let index = 0, lat = 0, lon = 0
  const out: LngLat[] = []
  const read = () => {
    let result = 0, shift = 0, b = 0
    do {
      if (index >= encoded.length || shift > 30) throw new Error('Géométrie d’itinéraire invalide.')
      b = encoded.charCodeAt(index++) - 63
      if (b < 0 || b > 63) throw new Error('Géométrie d’itinéraire invalide.')
      result |= (b & 0x1f) << shift
      shift += 5
    } while (b >= 0x20)
    return result & 1 ? ~(result >> 1) : result >> 1
  }
  while (index < encoded.length) {
    lat += read()
    lon += read()
    out.push([lon / 1e6, lat / 1e6])
  }
  if (out.length < 2 || out.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90)) throw new Error('Géométrie d’itinéraire invalide.')
  return out
}

const distanceM = (a: LngLat, b: LngLat) => {
  const rad = Math.PI / 180
  const dLat = (b[1] - a[1]) * rad, dLon = (b[0] - a[0]) * rad
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2
  const h = Math.max(0, Math.min(1, x))
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}

/** Choisit une gare terminale d'une remontée, jamais un point au milieu du câble. */
export function nearestLiftTerminal(coords: LngLat[], from: LngLat): LngLat | null {
  if (!Array.isArray(coords) || coords.length < 2) return null
  const first = coords[0], last = coords[coords.length - 1]
  const valid = (p: LngLat) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90
  if (!valid(from) || !valid(first) || !valid(last)) return null
  return distanceM(from, first) <= distanceM(from, last) ? first : last
}

class MinHeap {
  private items: { key: string; score: number }[] = []
  push(item: { key: string; score: number }) {
    this.items.push(item)
    let i = this.items.length - 1
    while (i > 0) {
      const p = Math.floor((i - 1) / 2)
      if (this.items[p].score <= item.score) break
      this.items[i] = this.items[p]; i = p
    }
    this.items[i] = item
  }
  pop() {
    if (!this.items.length) return undefined
    const first = this.items[0], last = this.items.pop()!
    if (this.items.length) {
      let i = 0
      while (true) {
        let c = i * 2 + 1
        if (c >= this.items.length) break
        if (c + 1 < this.items.length && this.items[c + 1].score < this.items[c].score) c++
        if (this.items[c].score >= last.score) break
        this.items[i] = this.items[c]; i = c
      }
      this.items[i] = last
    }
    return first
  }
  get length() { return this.items.length }
}

const WALKABLE = new Set(['path', 'footway', 'steps', 'track', 'pedestrian', 'cycleway', 'service', 'living_street', 'residential'])

/** Chemin cartographié ouvert aux piétons : ni privé, ni conditionnel, ni abandonné. */
export function walkable(t: Record<string, string>): boolean {
  if (!t.highway || !WALKABLE.has(t.highway)) return false
  const lifecycle = ['abandoned', 'disused', 'demolished', 'razed', 'removed', 'destroyed'].some((key) => t[key] && !['no', 'false', '0'].includes(t[key].toLowerCase())) || Object.entries(t).some(([k, v]) => /^(abandoned|disused|demolished|razed|removed|destroyed):/.test(k) && !['no', 'false', '0'].includes(v.toLowerCase()))
  return !(t.access === 'no' || t.access === 'private' || t.foot === 'no' || t.foot === 'private' || t['access:conditional'] || t['foot:conditional'] || (t.construction && t.construction !== 'no') || lifecycle)
}

/** Itinéraire piéton local : utilisable sans réseau avec le graphe OSM déjà téléchargé. */
export function localPedestrianRoute(data: OsmData, from: LngLat, to: LngLat): RouteResult | null {
  const graph = new Map<string, { point: LngLat; edges: { key: string; weight: number }[] }>()
  const keyOf = (p: LngLat) => `${p[0].toFixed(5)},${p[1].toFixed(5)}`
  const addNode = (p: LngLat) => {
    const key = keyOf(p)
    if (!graph.has(key)) graph.set(key, { point: p, edges: [] })
    return key
  }
  for (const el of data.elements) {
    if (el.type !== 'way' || !el.geometry || !el.tags || !walkable(el.tags)) continue
    const t = el.tags
    const pts = el.geometry.filter((p): p is { lat: number; lon: number } => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lon)).map((p) => [p.lon, p.lat] as LngLat)
    const oneWayFoot = t['oneway:foot'] ?? t['foot:oneway']
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], ka = addNode(a), kb = addNode(b)
      const w = distanceM(a, b)
      if (oneWayFoot === '-1') graph.get(kb)!.edges.push({ key: ka, weight: w })
      else {
        graph.get(ka)!.edges.push({ key: kb, weight: w })
        if (oneWayFoot !== 'yes') graph.get(kb)!.edges.push({ key: ka, weight: w })
      }
    }
  }
  if (!graph.size) return null
  const nearest = (p: LngLat, suffix: string) => {
    let bestKey = '', bestDistance = Infinity
    for (const [key, node] of graph) {
      const d = distanceM(p, node.point)
      if (d < bestDistance) { bestKey = key; bestDistance = d }
    }
    let bestSegment: { a: string; b: string; point: LngLat; fraction: number; distance: number; weight: number } | null = null
    for (const [aKey, aNode] of graph) for (const edge of aNode.edges) {
      const bNode = graph.get(edge.key)
      if (!bNode) continue
      const latScale = 111320
      const lonScale = 111320 * Math.cos(((aNode.point[1] + bNode.point[1]) / 2) * Math.PI / 180)
      const ax = (aNode.point[0] - p[0]) * lonScale
      const ay = (aNode.point[1] - p[1]) * latScale
      const dx = (bNode.point[0] - aNode.point[0]) * lonScale
      const dy = (bNode.point[1] - aNode.point[1]) * latScale
      const length2 = dx * dx + dy * dy
      if (!length2) continue
      const fraction = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length2))
      const snapped: LngLat = [aNode.point[0] + (bNode.point[0] - aNode.point[0]) * fraction, aNode.point[1] + (bNode.point[1] - aNode.point[1]) * fraction]
      const d = distanceM(p, snapped)
      if (d < bestDistance && (!bestSegment || d < bestSegment.distance)) bestSegment = { a: aKey, b: edge.key, point: snapped, fraction, distance: d, weight: edge.weight }
    }
    if (bestSegment && bestSegment.distance <= 150) {
      const key = `snap:${suffix}`
      graph.set(key, { point: bestSegment.point, edges: [] })
      const forwardEdges = graph.get(bestSegment.a)!.edges
      const forwardIndex = forwardEdges.findIndex((e) => e.key === bestSegment!.b)
      const forward = forwardIndex >= 0 ? forwardEdges.splice(forwardIndex, 1)[0] : undefined
      if (forward) {
        forwardEdges.push({ key, weight: forward.weight * bestSegment.fraction })
        graph.get(key)!.edges.push({ key: bestSegment.b, weight: forward.weight * (1 - bestSegment.fraction) })
      }
      const reverseEdges = graph.get(bestSegment.b)!.edges
      const reverseIndex = reverseEdges.findIndex((e) => e.key === bestSegment!.a)
      const reverse = reverseIndex >= 0 ? reverseEdges.splice(reverseIndex, 1)[0] : undefined
      if (reverse) {
        reverseEdges.push({ key, weight: reverse.weight * (1 - bestSegment.fraction) })
        graph.get(key)!.edges.push({ key: bestSegment.a, weight: reverse.weight * bestSegment.fraction })
      }
      return key
    }
    return bestDistance <= 150 ? bestKey : ''
  }
  const start = nearest(from, 'start'), goal = nearest(to, 'goal')
  if (!start || !goal) return null
  const dist = new Map<string, number>([[start, 0]])
  const previous = new Map<string, string>()
  const heap = new MinHeap()
  heap.push({ key: start, score: 0 })
  while (heap.length) {
    const current = heap.pop()!
    if (current.score !== dist.get(current.key)) continue
    if (current.key === goal) break
    for (const edge of graph.get(current.key)!.edges) {
      const next = current.score + edge.weight
      if (next < (dist.get(edge.key) ?? Infinity)) {
        dist.set(edge.key, next)
        previous.set(edge.key, current.key)
        heap.push({ key: edge.key, score: next })
      }
    }
  }
  if (!dist.has(goal)) return null
  const path = [goal]
  let cursor = goal
  while (cursor !== start) {
    const prev = previous.get(cursor)
    if (!prev) return null
    path.push(prev); cursor = prev
  }
  path.reverse()
  // seuls les chemins cartographiés sont tracés : aucun passage n'est inventé jusqu'à eux
  const coordinates = path.map((k) => graph.get(k)!.point)
  if (coordinates.length < 2) return null
  const startWalk = Math.round(distanceM(from, coordinates[0]))
  const endWalk = Math.round(distanceM(to, coordinates[coordinates.length - 1]))
  const length = dist.get(goal)! + distanceM(from, graph.get(start)!.point) + distanceM(to, graph.get(goal)!.point)
  return {
    coordinates,
    distanceKm: length / 1000,
    durationMin: length / 1000 / 4.5 * 60,
    instructions: [
      ...(startWalk > 15 ? [`Rejoindre le chemin cartographié à environ ${startWalk} m (liaison non tracée, à vérifier sur place).`] : []),
      'Suivre le cheminement piéton cartographié dans OpenStreetMap.',
      ...(endWalk > 15 ? [`La destination est à environ ${endWalk} m de la fin du chemin (liaison non tracée).`] : []),
    ],
    source: 'local-osm',
  }
}

export async function pedestrianRoute(from: LngLat, to: LngLat): Promise<RouteResult> {
  const payload = {
    locations: [{ lon: from[0], lat: from[1] }, { lon: to[0], lat: to[1] }],
    costing: 'pedestrian',
    units: 'kilometers',
    directions_options: { units: 'kilometers' },
  }
  const url = `https://valhalla1.openstreetmap.de/route?json=${encodeURIComponent(JSON.stringify(payload))}`
  const r = await fetch(url, { signal: AbortSignal.timeout(18000) })
  if (!r.ok) throw new Error(`Calcul d’itinéraire indisponible (${r.status})`)
  const j = await r.json()
  const leg = j.trip?.legs?.[0]
  if (!leg?.shape || !j.trip?.summary) throw new Error('Aucun itinéraire piéton trouvé pour ce trajet.')
  const distanceKm = Number(j.trip.summary.length)
  const durationMin = Number(j.trip.summary.time) / 60
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || !Number.isFinite(durationMin) || durationMin <= 0) throw new Error('Le moteur a renvoyé un itinéraire incomplet.')
  const coordinates = decodePolyline6(leg.shape)
  const startGap = distanceM(coordinates[0], from)
  const endGap = distanceM(coordinates[coordinates.length - 1], to)
  if (startGap > 250 || endGap > 250) throw new Error('Itinéraire refusé : le tracé reçu ne rejoint pas précisément le départ et la destination.')
  if (coordinates.some((p, i) => i > 0 && distanceM(coordinates[i - 1], p) > 5000)) throw new Error('Itinéraire refusé : la géométrie comporte une rupture anormale.')
  return {
    coordinates,
    distanceKm,
    durationMin,
    instructions: (leg.maneuvers ?? []).map((m: { instruction?: string }) => m.instruction).filter(Boolean),
    source: 'valhalla',
  }
}

export function locateUser(): Promise<LngLat> {
  if (!navigator.geolocation) return Promise.reject(new Error('La géolocalisation n’est pas disponible sur cet appareil.'))
  return new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(
    (p) => {
      const { longitude, latitude, accuracy } = p.coords
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return reject(new Error('Le GPS a renvoyé une position invalide.'))
      if (!Number.isFinite(accuracy) || accuracy <= 0) return reject(new Error('Le GPS n’a pas fourni de précision exploitable. Réessayez en extérieur.'))
      if (accuracy > 150) return reject(new Error(`Position GPS trop imprécise (±${Math.round(accuracy)} m). Attendez une meilleure précision avant de calculer un itinéraire.`))
      resolve([longitude, latitude])
    },
    (e) => reject(new Error(e.code === 1 ? 'La localisation est bloquée. Autorisez-la pour Schuss dans les réglages de votre téléphone.' : e.code === 2 ? 'Position introuvable. Vérifiez le GPS.' : 'La localisation a expiré. Réessayez.')),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
  ))
}
