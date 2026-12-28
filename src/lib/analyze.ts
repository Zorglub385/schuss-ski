// Parseur OSM → objets métier, puis mesures avec Turf.js
import { along, bearing, length, lineString } from '@turf/turf'
import { loadElevation } from './dem'
import { boundsOf, buildBoundary, touchesBounds, type Boundary } from './boundary'
import { isInsidePolygon } from './geo'
import { mainCluster } from './cluster'
import type { OsmData, OsmElement } from './overpass'
import type { Difficulty, Domain, Lift, LngLat, Piste, Profile, Sample, OperationalStatus, Poi, PoiCategory } from './types'
import type { Station } from './station'

const DIFF: Record<string, Difficulty> = {
  novice: 'verte',
  easy: 'bleue',
  intermediate: 'rouge',
  advanced: 'noire',
  expert: 'noire',
  freeride: 'noire',
}
const LIFT_TYPES: Record<string, string> = {
  cable_car: 'Téléphérique',
  gondola: 'Télécabine',
  mixed_lift: 'Télémix',
  chair_lift: 'Télésiège',
  drag_lift: 'Téléski',
  't-bar': 'Téléski à archets',
  'j-bar': 'Téléski',
  platter: 'Téléski à perches',
  rope_tow: 'Télécorde',
  magic_carpet: 'Tapis roulant',
}
export const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(telesiege|teleski|telecabine|tapis|telecorde|de la|de l|du|des|de)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

const meters = (a: LngLat, b: LngLat) => Math.hypot((b[0] - a[0]) * Math.cos(((a[1] + b[1]) * Math.PI) / 360), b[1] - a[1]) * 111_195
const lineM = (c: LngLat[]) => (c.length > 1 ? length(lineString(c), { units: 'meters' }) : 0)

function coordsOf(el: OsmElement, nodes: Map<number, LngLat>): LngLat[] {
  const geometry = el.geometry?.filter((g): g is { lat: number; lon: number } => !!g && Number.isFinite(g.lat) && Number.isFinite(g.lon)).map((g) => [g.lon, g.lat] as LngLat) ?? []
  if (geometry.length) return geometry
  return (el.nodes ?? []).map((n) => nodes.get(n)).filter((p): p is LngLat => !!p && Number.isFinite(p[0]) && Number.isFinite(p[1]))
}

/** Rééchantillonne tous les 20 m, lisse, puis calcule la pente sur une fenêtre de 60 m. */
function sample(coords: LngLat[], elev: (p: LngLat) => number): Sample[] {
  const len = lineM(coords)
  if (len < 5) return []
  const line = lineString(coords)
  const n = Math.max(2, Math.round(len / 20) + 1)
  const step = len / (n - 1)
  const pts = Array.from({ length: n }, (_, i) => along(line, i * step, { units: 'meters' }).geometry.coordinates as LngLat)
  const raw = pts.map(elev)
  const missing = raw.filter((v) => !Number.isFinite(v)).length
  if (missing === raw.length || missing / raw.length > 0.05) return []
  const valid = raw.map((v, i) => Number.isFinite(v) ? v : (raw.slice(0, i).reverse().find(Number.isFinite) ?? raw.slice(i + 1).find(Number.isFinite) ?? 0))
  const z = valid.map((v, i) => (i === 0 || i === n - 1 ? v : (valid[i - 1] + 2 * v + valid[i + 1]) / 4))
  const half = Math.max(1, Math.round(30 / step))
  return pts.map((p, i) => {
    const a = Math.max(0, i - half)
    const b = Math.min(n - 1, i + half)
    return { d: i * step, z: z[i], p, slope: (Math.abs(z[a] - z[b]) / Math.max((b - a) * step, 40)) * 100 }
  })
}

function profileOf(coords: LngLat[], elev: (p: LngLat) => number): Profile | null {
  if (coords.length < 2 || !Number.isFinite(elev(coords[0])) || !Number.isFinite(elev(coords[coords.length - 1]))) return null
  const s = sample(coords, elev)
  if (!s.length) return null
  const len = s[s.length - 1].d
  const zs = s.map((x) => x.z)
  const max = s.reduce((m, x) => (x.slope > m.slope ? x : m), s[0])
  return {
    samples: s,
    length: len,
    top: Math.max(...zs),
    bottom: Math.min(...zs),
    drop: Math.max(...zs) - Math.min(...zs),
    avgSlope: (Math.abs(zs[0] - zs[zs.length - 1]) / len) * 100,
    maxSlope: max.slope,
    maxAt: max.d,
    bearing: (bearing(s[0].p, s[s.length - 1].p) + 360) % 360,
  }
}

/** Points espacés d'au plus ~20 m le long d'un tracé. */
function everyFew(c: LngLat[]): LngLat[] {
  return c.flatMap((p, i) => {
    if (!i) return [p]
    const a = c[i - 1]
    const n = Math.max(1, Math.ceil(meters(a, p) / 20))
    return Array.from({ length: n }, (_, k) => [a[0] + ((p[0] - a[0]) * (k + 1)) / n, a[1] + ((p[1] - a[1]) * (k + 1)) / n] as LngLat)
  })
}

const rings = new WeakMap<LngLat[], LngLat[]>()
/** Toujours le même objet pour une surface : la validité du polygone (coûteuse) n'est alors calculée qu'une fois. */
const ringOf = (area: LngLat[]) => {
  let ring = rings.get(area)
  if (!ring) rings.set(area, (ring = [...area, area[0]]))
  return ring
}

/**
 * Les pistes larges sont dessinées dans OSM par un tracé nommé et une surface sans nom :
 * la surface (ou le court tronçon sans nom) est rattachée à la piste qu'elle prolonge.
 */
export function mergeUnnamed(pistes: Piste[], elev: (p: LngLat) => number) {
  // une surface nommée dont la piste a aussi un tracé (étiquetée autrement) : une seule piste
  for (const p of [...pistes]) {
    if (!p.named || p.segments.length || !p.areas.length) continue
    const line = pistes.find((o) => o !== p && o.segments.length && normalize(o.name) === normalize(p.name))
    if (!line) continue
    line.areas.push(...p.areas)
    line.osm.push(...p.osm)
    pistes.splice(pistes.indexOf(p), 1)
  }
  const named = pistes.filter((p) => p.named).map((p) => ({ piste: p, points: p.segments.flatMap(everyFew) }))
  const absorbed = new Set<Piste>()
  const touched = new Set<Piste>()
  // rectangles englobants : on ne compare que les tracés qui peuvent se toucher
  const boxes = new Map(named.map((n) => [n, n.points.length ? boundsOf(n.points) : null]))
  const M = 0.0004 // environ 35 m
  const close = (n: (typeof named)[number], [s, w, nn, e]: [number, number, number, number]) => {
    const b = boxes.get(n)
    return !!b && b[0] <= nn + M && b[2] >= s - M && b[1] <= e + M && b[3] >= w - M
  }
  for (const p of pistes) {
    if (p.named) continue
    const compatible = (o: Piste) => o.difficulty === p.difficulty || o.difficulty === 'inconnue' || p.difficulty === 'inconnue'
    // surfaces : la piste dont l'axe traverse le plus la surface
    for (const area of [...p.areas]) {
      const closed = area[0][0] === area[area.length - 1][0] && area[0][1] === area[area.length - 1][1]
      const ring = closed ? area : [...area, area[0]]
      let best: Piste | null = null
      let score = 0
      const box = boundsOf(area)
      for (const candidate of named) {
        if (!close(candidate, box)) continue
        const { piste, points } = candidate
        const inside = points.filter((q) => isInsidePolygon(q, ring)).length
        const touching = !inside && compatible(piste) && area.some((v) => points.some((q) => meters(v, q) < 20))
        const value = inside * (compatible(piste) ? 2 : 1) + (touching ? 0.5 : 0)
        if (value > score) [best, score] = [piste, value]
      }
      if (best) { best.areas.push(area); best.osm.push(...p.osm); p.areas.splice(p.areas.indexOf(area), 1) }
    }
    // tronçons : rattachés s'ils relient la même piste aux deux bouts, ou s'ils sont courts et la touchent
    for (const segment of [...p.segments]) {
      const ends = [segment[0], segment[segment.length - 1]]
      const box = boundsOf(segment)
      // l'axe tracé à l'intérieur d'une surface nommée qui n'a pas de tracé à elle
      const along = everyFew(segment)
      const surface = named.find(({ piste }) => (!piste.segments.length || touched.has(piste)) && compatible(piste) &&
        along.filter((q) => piste.areas.some((area) => isInsidePolygon(q, ringOf(area)))).length > along.length * 0.6)
      const match = surface ?? named.find((candidate) => {
        const { piste, points } = candidate
        if (!compatible(piste) || !close(candidate, box)) return false
        const touching = ends.filter((e) => points.some((q) => meters(e, q) < 25)).length
        return touching === 2 || (touching === 1 && lineM(segment) < 250)
      })
      if (!match) continue
      const i = p.segments.indexOf(segment)
      match.piste.segments.push(segment)
      match.piste.segSamples.push(p.segSamples[i])
      match.piste.lengthM += lineM(segment)
      match.piste.osm.push(...p.osm)
      p.segments.splice(i, 1)
      p.segSamples.splice(i, 1)
      p.lengthM -= lineM(segment)
      touched.add(match.piste)
    }
    if (!p.segments.length && !p.areas.length) absorbed.add(p)
  }
  for (const piste of touched) piste.profile = profileOf(mainChain(piste.segments), elev)
  pistes.splice(0, pistes.length, ...pistes.filter((p) => !absorbed.has(p)))
}

const downhill = (c: LngLat[], elev: (p: LngLat) => number) => {
  const a = elev(c[0]), b = elev(c[c.length - 1])
  return !Number.isFinite(a) || !Number.isFinite(b) || a >= b ? c : [...c].reverse()
}

export const lifecycleAbandoned = (t: Record<string, string>) => {
  const affirmative = (value?: string) => value !== undefined && !['no', 'false', '0', ''].includes(String(value).trim().toLowerCase())
  if (['abandoned', 'disused', 'demolished', 'razed', 'removed', 'destroyed', 'piste:abandoned'].some((key) => affirmative(t[key]))) return true
  return Object.entries(t).some(([key, value]) =>
    /^(abandoned|disused|demolished|razed|removed|destroyed):/.test(key) && affirmative(value),
  )
}

export function operationalStatus(t: Record<string, string>, _piste = false): OperationalStatus {
  const affirmative = (value?: string) => value !== undefined && !['no', 'false', '0', ''].includes(String(value).trim().toLowerCase())
  if (affirmative(t.construction) || Object.entries(t).some(([k, v]) => /^(construction|proposed|planned):/.test(k) && affirmative(v))) return 'planned'
  if (lifecycleAbandoned(t)) return t.disused === 'yes' || Object.keys(t).some((k) => k.startsWith('disused:')) ? 'disused' : 'abandoned'
  const raw = (t['piste:status'] ?? t['aerialway:status'] ?? t.operational_status ?? t.status ?? '').toLowerCase().replace(/[ -]/g, '_')
  if (['open', 'opened', 'yes', 'operational'].includes(raw)) return 'open'
  if (['closed', 'no', 'not_operational'].includes(raw)) return 'closed'
  if (['temporary', 'temporarily_closed', 'suspended', 'stopped', 'maintenance'].includes(raw)) return 'temporary'
  if (['planned', 'proposed', 'construction'].includes(raw)) return 'planned'
  if (['abandoned', 'removed', 'demolished', 'razed', 'destroyed'].includes(raw)) return 'abandoned'
  if (raw === 'disused') return 'disused'
  return 'unknown'
}

function aggregateStatus(tags: Record<string, string>[]): OperationalStatus {
  const values = tags.map((t) => operationalStatus(t, true))
  if (values.includes('closed')) return 'closed'
  if (values.includes('temporary')) return 'temporary'
  if (values.every((v) => v === 'open')) return 'open'
  return 'unknown'
}

const poiCategory = (t: Record<string, string>): [PoiCategory, string] | null => {
  const a = t.amenity, tour = t.tourism, shop = t.shop, leisure = t.leisure, natural = t.natural
  if (a === 'restaurant' || a === 'cafe' || a === 'fast_food' || a === 'food_court' || a === 'bar' || a === 'pub') return ['restaurant', 'Restauration']
  if (a === 'toilets') return ['toilets', 'Toilettes']
  if (a === 'parking' || a === 'parking_entrance') return ['parking', 'Parking']
  if (a === 'first_aid' || a === 'hospital' || a === 'clinic' || a === 'doctors' || a === 'dentist' || a === 'fire_station' || a === 'pharmacy' || !!t.emergency) return ['first_aid', 'Secours et santé']
  if (a === 'shelter' || tour === 'alpine_hut') return ['shelter', 'Abri / refuge']
  if (t.aerialway === 'station') return ['lift_station', 'Gare de remontée']
  if (a === 'drinking_water' || a === 'fountain' || natural === 'spring' || t.man_made === 'water_tap' || t.man_made === 'water_well') return ['water', 'Eau potable']
  if (tour === 'information' || t.information) return ['information', 'Information']
  if (tour === 'hotel' || tour === 'guest_house' || tour === 'hostel' || tour === 'chalet') return ['accommodation', 'Hébergement']
  if (tour === 'viewpoint' || natural === 'peak') return ['viewpoint', natural === 'peak' ? 'Sommet' : 'Point de vue']
  if (natural === 'saddle') return ['other', 'Col']
  if (tour === 'picnic_site' || leisure === 'picnic_table') return ['picnic', 'Pique-nique']
  if (a === 'bus_station' || t.public_transport || t.highway === 'bus_stop' || t.railway === 'station' || t.railway === 'halt' || t.railway === 'tram_stop') return ['transport', 'Transport']
  if (shop === 'sports' || shop === 'outdoor' || shop === 'ski') return ['ski_rental', 'Location / magasin de ski']
  if (shop) return ['shop', 'Commerce']
  if (a || tour || leisure) return ['other', 'Service']
  return null
}

function poiCoords(el: OsmElement): LngLat | null {
  const p = el.center ?? (Number.isFinite(el.lat) && Number.isFinite(el.lon) ? { lat: el.lat!, lon: el.lon! } : null)
  if (p) return [p.lon, p.lat]
  const ownGeometry = el.geometry?.filter((x): x is { lat: number; lon: number } => !!x && Number.isFinite(x.lat) && Number.isFinite(x.lon)) ?? []
  const g = ownGeometry.length ? ownGeometry : el.members?.flatMap((m) => m.geometry?.filter((x): x is { lat: number; lon: number } => !!x && Number.isFinite(x.lat) && Number.isFinite(x.lon)) ?? []) ?? []
  if (!g.length) return null
  return [g.reduce((a, x) => a + x.lon, 0) / g.length, g.reduce((a, x) => a + x.lat, 0) / g.length]
}

function safeWebsite(value?: string) {
  if (!value) return undefined
  try {
    const raw = value.trim()
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined
  } catch { return undefined }
}

/** Plus long enchaînement descendant de tronçons bout à bout. */
function mainChain(segs: LngLat[][]): LngLat[] {
  const next = segs.map((s) =>
    segs.map((t, j) => ({ j, gap: meters(s[s.length - 1], t[0]) })).filter((x) => x.gap < 30 && segs[x.j] !== s),
  )
  let best: number[] = []
  let bestLen = 0
  let budget = 4000
  const lens = segs.map(lineM)
  const walk = (i: number, path: number[], len: number) => {
    if (len > bestLen) [best, bestLen] = [path, len]
    if (budget-- < 0) return
    for (const { j } of next[i]) if (!path.includes(j)) walk(j, [...path, j], len + lens[j])
  }
  segs.forEach((_, i) => walk(i, [i], lens[i]))
  return best.flatMap((i) => segs[i])
}

export const yesNo = (v?: string) => {
  if (v === undefined || v === '') return null
  const value = v.trim().toLowerCase()
  if (['no', 'false', '0', 'off'].includes(value)) return false
  if (['yes', 'true', '1', 'on'].includes(value)) return true
  return null
}

/** Surfaces de pistes décrites par une relation : les bouts de contour sont raccordés en anneaux fermés. */
export function areaRings(data: OsmData): { id: number; tags: Record<string, string>; c: LngLat[] }[] {
  const near = (a: LngLat, b: LngLat) => Math.abs(a[0] - b[0]) < 2e-6 && Math.abs(a[1] - b[1]) < 2e-6
  return data.elements.flatMap((rel) => {
    if (rel.type !== 'relation' || rel.tags?.type !== 'multipolygon' || !rel.tags['piste:type']) return []
    const open = (rel.members ?? [])
      .filter((m) => m.type === 'way' && m.role !== 'inner')
      .map((m) => (m.geometry ?? []).filter((p): p is { lat: number; lon: number } => !!p).map((p) => [p.lon, p.lat] as LngLat))
      .filter((c) => c.length > 1)
    const rings: LngLat[][] = []
    while (open.length) {
      let ring = open.pop()!
      while (!near(ring[0], ring[ring.length - 1])) {
        const end = ring[ring.length - 1]
        const i = open.findIndex((c) => near(c[0], end) || near(c[c.length - 1], end))
        if (i < 0) break
        const [next] = open.splice(i, 1)
        ring = ring.concat((near(next[0], end) ? next : [...next].reverse()).slice(1))
      }
      if (ring.length > 3 && near(ring[0], ring[ring.length - 1])) rings.push(ring)
    }
    // identifiant négatif : ne pas entrer en collision avec un way
    return rings.map((c, i) => ({ id: -(rel.id * 100 + i), tags: { ...rel.tags, area: 'yes' }, c }))
  })
}

export async function analyze(data: OsmData, station: Station): Promise<Domain> {
  const nodes = new Map<number, LngLat>()
  for (const e of data.elements) if (e.type === 'node') nodes.set(e.id, [e.lon!, e.lat!])

  // étiquettes héritées des relations (pistes découpées en plusieurs ways). Pas des relations « site » (elles
  // regroupent toute la station) ni des « multipolygon », dont les membres ne sont que des bouts de contour.
  const inherited = new Map<number, Record<string, string>>()
  for (const e of data.elements)
    if (e.type === 'relation' && e.tags?.type !== 'site' && e.tags?.type !== 'multipolygon')
      for (const mb of e.members ?? []) if (mb.type === 'way') inherited.set(mb.ref, e.tags ?? {})

  const ways = data.elements
    .filter((e) => e.type === 'way')
    .map((e) => ({ id: e.id, tags: { ...inherited.get(e.id), ...e.tags } as Record<string, string>, c: coordsOf(e, nodes) }))
    .filter((w) => w.c.length > 1)
  ways.push(...areaRings(data))

  const isPiste = (t: Record<string, string>) => t['piste:type'] === 'downhill' || (!!station.nordic && t['piste:type'] === 'nordic')
  // les données préparées par le robot connaissent l'emprise réelle de la station
  if (data.bbox) station = { ...station, bbox: data.bbox }
  const elev = await loadElevation(ways.filter((w) => isPiste(w.tags) || w.tags.aerialway).flatMap((w) => w.c))

  const groups = new Map<string, typeof ways>()
  for (const w of ways) {
    if (!isPiste(w.tags) || w.tags.aerialway || lifecycleAbandoned(w.tags) || ['planned', 'abandoned', 'disused'].includes(operationalStatus(w.tags, true))) continue
    const name = w.tags['piste:name'] ?? w.tags.name
    const key = name ? `${normalize(name)}|${w.tags['piste:difficulty'] ?? ''}|${w.tags['piste:ref'] ?? w.tags.ref ?? ''}` : `w${w.id}`
    groups.set(key, [...(groups.get(key) ?? []), w])
  }

  const pistes: Piste[] = [...groups.values()].map((g) => {
    const t = Object.assign({}, ...g.map((w) => w.tags)) as Record<string, string>
    const isArea = (w: (typeof g)[number]) =>
      w.tags.area === 'yes' || (w.c.length > 3 && meters(w.c[0], w.c[w.c.length - 1]) < 1)
    const segments = g.filter((w) => !isArea(w)).map((w) => (w.tags['piste:type'] === 'nordic' ? w.c : downhill(w.c, elev)))
    const segSamples = segments.map((s) => sample(s, elev))
    const snowVals = g.map((w) => yesNo(w.tags['piste:snowmaking'] ?? w.tags.snowmaking))
    const name = t['piste:name'] ?? t.name
    let below = 0
    for (const s of segSamples)
      for (let i = 1; i < s.length; i++) if ((s[i].z + s[i - 1].z) / 2 < 1600) below += s[i].d - s[i - 1].d
    return {
      id: `p${g[0].id}`,
      kind: 'piste',
      name: name ?? (t['piste:ref'] ?? t.ref ? `Piste ${t['piste:ref'] ?? t.ref}` : 'Tronçon sans nom'),
      named: !!name,
      ref: t['piste:ref'] ?? t.ref,
      difficulty: DIFF[t['piste:difficulty']] ?? 'inconnue',
      status: aggregateStatus(g.map((w) => w.tags)),
      statusSource: g.some((w) => !!w.tags['piste:status']) ? 'OpenStreetMap' : undefined,
      segments,
      areas: g.filter(isArea).map((w) => w.c),
      lengthM: segments.reduce((a, s) => a + lineM(s), 0),
      profile: segments.length ? profileOf(mainChain(segments), elev) : null,
      segSamples,
      snow: snowVals.includes(true) ? true : snowVals.length > 0 && snowVals.every((value) => value === false) ? false : null,
      grooming: t['piste:grooming'],
      lit: t['piste:lit'] ?? t.lit,
      below1600: below,
      osm: g.map((w) => w.id),
    }
  })

  const lifts: Lift[] = ways
    .filter((w) => LIFT_TYPES[w.tags.aerialway] && !lifecycleAbandoned(w.tags) && !['planned', 'abandoned', 'disused'].includes(operationalStatus(w.tags)))
    .map((w) => {
      const t = w.tags
      let c = w.c
      if (elev(c[0]) > elev(c[c.length - 1])) c = [...c].reverse() // bas → haut
      const profile = profileOf(c, elev)
      const name = t.name ?? LIFT_TYPES[t.aerialway]
      const key = normalize(name)
      const low = elev(c[0]) < 950
      const meta =
        station.lifts?.find((m) => m.match.includes(key)) ??
        (low && t.aerialway === 'gondola' ? station.lifts?.find((m) => m.lowStart) : undefined)
      const osmYear = parseInt(t.start_date ?? '', 10) || undefined
      const detachableTag = t['aerialway:detachable']
      const detachable = detachableTag === 'yes' ? true : detachableTag === 'no' ? false : meta?.code.startsWith('TSD') ? true : meta?.code.startsWith('TSF') ? false : null
      return {
        id: `l${w.id}`,
        kind: 'lift',
        name,
        type: t.aerialway,
        typeLabel: LIFT_TYPES[t.aerialway],
        status: operationalStatus(t),
        statusSource: t['aerialway:status'] || t.operational_status || t.status ? 'OpenStreetMap' : undefined,
        coords: c,
        profile,
        lengthM: lineM(c),
        capacity: positiveInteger(t['aerialway:capacity']),
        occupancy: positiveInteger(t['aerialway:occupancy']),
        durationMin: parseDuration(t['aerialway:duration'] ?? t.duration),
        detachable,
        year: osmYear ?? meta?.year,
        yearSource: osmYear ? 'OpenStreetMap' : meta ? 'Wikipédia' : undefined,
        code: meta?.code,
        sector: meta?.sector,
        osm: [w.id],
      }
    })

  const pois: Poi[] = data.elements.flatMap((el) => {
    const t = el.tags ?? {}
    if (lifecycleAbandoned(t) || ['abandoned', 'disused', 'planned'].includes(operationalStatus(t))) return []
    const category = poiCategory(t)
    const coords = poiCoords(el)
    if (!category || !coords) return []
    const name = t.name ?? t['name:fr'] ?? category[1]
    return [{ id: `o${el.type[0]}${el.id}`, name, category: category[0], categoryLabel: category[1], coords, tags: t, openingHours: t.opening_hours, wheelchair: t.wheelchair, phone: t.phone ?? t['contact:phone'], website: safeWebsite(t.website ?? t['contact:website']), osm: el.id }]
  })
  mergeUnnamed(pistes, elev)
  // les stations voisines présentes dans le rectangle de recherche sont écartées
  const shapes = [...pistes.flatMap((p) => [...p.segments, ...p.areas].map((line) => ({ id: p.id, line }))), ...lifts.map((l) => ({ id: l.id, line: l.coords }))]
  const keep = station.center ? mainCluster(shapes.map((s) => s.line), station.center, station.clusterGapMeters) : shapes.map(() => true)
  const kept = new Set(shapes.filter((_, i) => keep[i]).map((s) => s.id))
  pistes.splice(0, pistes.length, ...pistes.filter((p) => kept.has(p.id)))
  lifts.splice(0, lifts.length, ...lifts.filter((l) => kept.has(l.id)))
  const computed = stationBoundary(station, pistes, lifts, pois)
  const boundary = computed && data.boundary ? { ...computed, polygon: data.boundary, bounds: boundsOf(data.boundary) } : computed
  const within = (points: LngLat[]) => !boundary || points.some((p) => isInsidePolygon(p, boundary.polygon))
  const uniquePois = pois.filter((poi) => within([poi.coords])).filter((poi, index, kept) => kept.findIndex((other) => other === poi || (other.category === poi.category && normalize(other.name) === normalize(poi.name) && meters(other.coords, poi.coords) < 18)) === index)
  return {
    boundary,
    pistes: pistes.filter((p) => (p.segments.length || p.areas.length) && within([...p.segments.flat(), ...p.areas.flat()])),
    lifts: lifts.filter((l) => within(l.coords)),
    pois: uniquePois,
    fetchedAt: data.fetchedAt,
    elevationAvailable: pistes.some((p) => !!p.profile) || lifts.some((l) => !!l.profile),
    excludedLifecycle: ways.filter((w) => lifecycleAbandoned(w.tags)).length,
  }
}

/** Le cœur (pistes, remontées) est limité à la zone de recherche ; les services ne comptent que près de lui. */
function stationBoundary(station: Station, pistes: Piste[], lifts: Lift[], pois: Poi[]): Boundary | null {
  const seed = station.bbox
  if (!station.boundary || !seed) return null
  const shapes = [...pistes.flatMap((p) => [...p.segments, ...p.areas]), ...lifts.map((l) => l.coords)]
  return buildBoundary(shapes.filter((c) => touchesBounds(c, seed)).flat(), pois.map((p) => p.coords), station.boundary)
}

const positiveInteger = (v?: string) => {
  if (!v) return undefined
  const n = Number.parseInt(v, 10)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}

export function parseDuration(v?: string) {
  if (!v) return undefined
  const p = v.trim().split(':').map(Number)
  if (p.length < 1 || p.length > 3 || p.some((n) => !Number.isFinite(n) || n < 0)) return undefined
  if (p.length === 1) return p[0] > 0 ? p[0] : undefined
  if (p.slice(1).some((n) => n >= 60)) return undefined
  const minutes = p.length === 3 ? p[0] * 60 + p[1] + p[2] / 60 : p[0] + p[1] / 60
  return minutes > 0 ? minutes : undefined
}

// ——— Lectures du domaine ———

export function liftColor(l: Lift, mode: 'type' | 'age' | 'debit') {
  if (mode === 'type') {
    if (/gondola|cable|mixed/.test(l.type)) return '#F59E0B'
    if (l.type === 'chair_lift') return l.detachable === true ? '#38BDF8' : l.detachable === false ? '#A78BFA' : '#64748B'
    return '#334155'
  }
  const value = mode === 'age' ? l.year : l.capacity
  if (!value) return '#64748B'
  if (mode === 'age') return value < 1985 ? '#F43F5E' : value < 2000 ? '#FB923C' : value < 2010 ? '#FACC15' : '#10B981'
  return value < 900 ? '#7DD3FC' : value < 1800 ? '#38BDF8' : value < 2400 ? '#8B5CF6' : '#D946EF'
}

export const DIFF_COLOR: Record<Difficulty, string> = {
  verte: '#22C55E',
  bleue: '#2F7BF6',
  rouge: '#EF3340',
  noire: '#111318',
  inconnue: '#94A3B8',
}
// barème propre à l'application (la couleur officielle n'obéit à aucun seuil national)
export const SLOPE_STEPS = [
  { max: 18, color: '#22C55E', label: 'moins de 18 %' },
  { max: 30, color: '#2F7BF6', label: '18 à 30 %' },
  { max: 45, color: '#EF3340', label: '30 à 45 %' },
  { max: Infinity, color: '#111318', label: 'plus de 45 %' },
]
export const slopeColor = (s: number) => SLOPE_STEPS.find((x) => s < x.max)!.color

export function verdict(p: Piste): { label: string; tone: 'trap' | 'easy'; why: string } | null {
  if (!p.profile || p.profile.length < 150) return null
  const m = p.profile.maxSlope
  if (p.difficulty === 'verte' && m >= 25) return { label: 'Piège à débutants', tone: 'trap', why: `Verte avec un passage à ${m.toFixed(0)} %` }
  if (p.difficulty === 'bleue' && m >= 35) return { label: 'Piège à débutants', tone: 'trap', why: `Bleue avec un mur à ${m.toFixed(0)} %` }
  if (p.difficulty === 'noire' && m < 40) return { label: 'Noire flatteuse', tone: 'easy', why: `Jamais plus de ${m.toFixed(0)} %` }
  if (p.difficulty === 'rouge' && m < 25) return { label: 'Rouge flatteuse', tone: 'easy', why: `Jamais plus de ${m.toFixed(0)} %` }
  return null
}

/** Pistes qui partent du sommet d'une remontée / qui ramènent à son départ. */
export function links(d: Domain, l: Lift) {
  if (!l.profile || l.coords.length < 2) return { from: [] as Piste[], to: [] as Piste[] }
  const top = l.coords[l.coords.length - 1]
  const bottom = l.coords[0]
  const near = (pt: LngLat, c: LngLat[], r: number) => c.some((q) => meters(pt, q) < r)
  return {
    from: d.pistes.filter((p) => !!p.profile && p.segments.some((s) => meters(top, s[0]) < 150 || near(top, s, 60))),
    to: d.pistes.filter((p) => !!p.profile && p.segments.some((s) => meters(bottom, s[s.length - 1]) < 150)),
  }
}
export const servingLifts = (d: Domain, p: Piste) =>
  d.lifts.filter((l) => l.status === 'open' && links(d, l).from.some((x) => x.id === p.id))

/** Heuristique : débit qui arrive par piste de dégagement. */
export function bottlenecks(d: Domain) {
  const done = new Set<string>()
  const out: { lifts: Lift[]; inflow: number; exits: number }[] = []
  const candidates = d.lifts.filter((l) => l.status === 'open')
  for (const l of candidates) {
    if (done.has(l.id) || !l.capacity) continue
    const top = l.coords[l.coords.length - 1]
    const group = candidates.filter((o) => o.capacity && meters(top, o.coords[o.coords.length - 1]) < 180)
    group.forEach((g) => done.add(g.id))
    const exits = new Set(group.flatMap((g) => links(d, g).from.filter((p) => p.status === 'open').map((p) => p.id))).size
    const inflow = group.reduce((a, g) => a + g.capacity!, 0)
    if (exits && inflow / exits > 1500) out.push({ lifts: group, inflow, exits })
  }
  return out.sort((a, b) => b.inflow / b.exits - a.inflow / a.exits)
}

export function stats(d: Domain) {
  const km = d.pistes.reduce((a, p) => a + p.lengthM, 0) / 1000
  const tagged = d.pistes.filter((p) => p.snow !== null).reduce((a, p) => a + p.lengthM, 0) / 1000
  const snow = d.pistes.filter((p) => p.snow === true).reduce((a, p) => a + p.lengthM, 0) / 1000
  const elevationKm = d.pistes.reduce((total, p) => total + p.segSamples.reduce((sum, samples) => sum + (samples.length > 1 ? samples[samples.length - 1].d / 1000 : 0), 0), 0)
  const low = d.pistes.reduce((a, p) => a + p.below1600, 0) / 1000
  const dated = d.lifts.filter((l) => l.year)
  return {
    km,
    snowKm: snow,
    taggedKm: tagged,
    elevationKm,
    lowPct: elevationKm ? (low / elevationKm) * 100 : null,
    avgYear: dated.length ? Math.round(dated.reduce((a, l) => a + l.year!, 0) / dated.length) : undefined,
    dated: dated.length,
    capacity: d.lifts.reduce((a, l) => a + (l.capacity ?? 0), 0),
    withCapacity: d.lifts.filter((l) => l.capacity).length,
  }
}
