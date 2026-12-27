// Paquet hors ligne : seulement ce qu'il faut pour se repérer, skier et appeler à l'aide.
import { clipToBoundary, type OsmData, type OsmElement } from './overpass'
import type { LngLat } from './types'

const KEEP = new Set([
  'name', 'name:fr', 'ref', 'type', 'area', 'aerialway', 'aerialway:duration', 'oneway', 'oneway:foot', 'foot:oneway',
  'piste:type', 'piste:name', 'piste:ref', 'piste:difficulty', 'piste:status', 'piste:oneway', 'piste:grooming',
  'aerialway:status', 'operational_status', 'status', 'access', 'foot', 'access:conditional', 'foot:conditional',
  'highway', 'amenity', 'tourism', 'emergency', 'shop', 'opening_hours', 'phone', 'contact:phone',
])
const LIFECYCLE = /^(abandoned|disused|demolished|razed|removed|destroyed|construction|proposed|planned)(:|$)|^piste:abandoned$/

/** Vrai si l'élément sert à skier, marcher ou se mettre en sécurité. */
function essential(t: Record<string, string>): boolean {
  if (t['piste:type'] || t.aerialway || t.highway) return true
  return (
    /^(restaurant|cafe|fast_food|bar|toilets|drinking_water|parking|shelter|first_aid|hospital|clinic|doctors|pharmacy)$/.test(t.amenity ?? '') ||
    /^(information|alpine_hut)$/.test(t.tourism ?? '') ||
    !!t.emergency ||
    /^(ski|sports)$/.test(t.shop ?? '')
  )
}

const round = (n: number) => Math.round(n * 1e6) / 1e6
const point = (p: { lat: number; lon: number } | null) => (p ? { lat: round(p.lat), lon: round(p.lon) } : null)

export function essentialData(data: OsmData, boundary: LngLat[]): OsmData {
  const clipped = clipToBoundary(data, boundary)
  const members = new Set<number>()
  for (const el of clipped.elements) if (el.tags && essential(el.tags)) for (const m of el.members ?? []) members.add(m.ref)
  const elements = clipped.elements.flatMap((el): OsmElement[] => {
    const tags = el.tags ?? {}
    if (!essential(tags) && !members.has(el.id)) return []
    const out: OsmElement = { type: el.type, id: el.id, tags: Object.fromEntries(Object.entries(tags).filter(([k]) => KEEP.has(k) || LIFECYCLE.test(k))) }
    if (el.geometry) out.geometry = el.geometry.map(point)
    else if (el.nodes) out.nodes = el.nodes
    if (el.center) out.center = el.center
    if (el.lat !== undefined) { out.lat = round(el.lat); out.lon = round(el.lon!) }
    if (el.members) out.members = el.members.map((m) => ({ ...m, geometry: m.geometry?.map(point) }))
    return [out]
  })
  // la limite est enregistrée telle quelle : retirer des services ne doit pas la déplacer
  return { fetchedAt: data.fetchedAt, elements, boundary, bbox: data.bbox }
}
