// Référence indépendante : les domaines skiables d'OpenSkiMap (ODbL, © OpenStreetMap, OpenSkiMap.org).
// Au plus un téléchargement par jour, comme le demande le site. Résumé conservé dans scripts/reference.json.
import fs from 'node:fs'
import path from 'node:path'
import { root } from './load-ts.mjs'

const URL_AREAS = 'https://tiles.openskimap.org/geojson/ski_areas.geojson'
const FILE = path.join(root, 'scripts/reference.json')
const PYRENEES = { south: 41.8, north: 43.4, west: -1.8, east: 2.6 }

const flat = (c) => (typeof c[0] === 'number' ? [c] : c.flatMap(flat))
const sum = (list, key) => list.reduce((n, x) => n + (x?.[key] ?? 0), 0)
const round = (n, d = 5) => Math.round(n * 10 ** d) / 10 ** d

export function summarize(features) {
  return features.flatMap((f) => {
    const p = f.properties ?? {}
    if (!p.name || !f.geometry) return []
    const points = flat(f.geometry.coordinates)
    const lons = points.map((c) => c[0]), lats = points.map((c) => c[1])
    const center = [round((Math.min(...lons) + Math.max(...lons)) / 2), round((Math.min(...lats) + Math.max(...lats)) / 2)]
    if (center[1] < PYRENEES.south || center[1] > PYRENEES.north || center[0] < PYRENEES.west || center[0] > PYRENEES.east) return []
    const runs = p.statistics?.runs?.byActivity ?? {}
    return [{
      name: p.name,
      status: p.status ?? null,
      activities: p.activities ?? [],
      center,
      downhillKm: round(sum(Object.values(runs.downhill?.byDifficulty ?? {}), 'lengthInKm'), 1),
      nordicKm: round(sum(Object.values(runs.nordic?.byDifficulty ?? {}), 'lengthInKm'), 1),
      lifts: sum(Object.values(p.statistics?.lifts?.byType ?? {}), 'count'),
    }]
  }).sort((a, b) => a.name.localeCompare(b.name))
}

export async function loadReference() {
  const saved = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null
  if (saved && Date.now() - saved.fetchedAt < 86_400_000) return saved.areas
  try {
    const response = await fetch(URL_AREAS, { headers: { 'User-Agent': 'schuss-ski data check (https://github.com/Zorglub385/schuss-ski)' }, signal: AbortSignal.timeout(180_000) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const areas = summarize((await response.json()).features)
    if (areas.length < 20) throw new Error(`seulement ${areas.length} domaines`)
    fs.writeFileSync(FILE, JSON.stringify({ fetchedAt: Date.now(), areas }, null, 1) + '\n')
    return areas
  } catch (error) {
    console.error(`Référence OpenSkiMap indisponible (${error.message})`)
    return saved?.areas ?? []
  }
}

const COMMON = new Set(['station', 'ski', 'de', 'des', 'du', 'la', 'le', 'les', 'l', 'd', 'domaine', 'skiable', 'resort', 'estacion', 'esqui', 'espace', 'nordique', 'val', 'vall', 'pyrenees'])
const words = (name) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !COMMON.has(w))

export const kmBetween = (a, b) => Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111.2

/**
 * Le domaine de référence d'une station : un nom qui se ressemble, à moins de 15 km.
 * « references » dans le fichier de la station liste les domaines à additionner (ex. Astún + Candanchú).
 */
export function matchReference(station, areas) {
  if (station.references) {
    const parts = station.references.map((name) => areas.find((a) => a.name === name && kmBetween(station.center, a.center) < 20)).filter(Boolean)
    if (parts.length !== station.references.length) return null
    const total = (key) => parts.reduce((n, a) => n + a[key], 0)
    const mean = (i) => parts.reduce((n, a) => n + a.center[i], 0) / parts.length
    return { name: station.references.join(' + '), status: 'operating', open: true, center: [mean(0), mean(1)], downhillKm: total('downhillKm'), nordicKm: total('nordicKm'), lifts: total('lifts') }
  }
  const mine = words(`${station.name} ${station.id}`)
  const scored = areas.flatMap((area) => {
    const km = kmBetween(station.center, area.center)
    const theirs = words(area.name)
    const shared = theirs.filter((w) => mine.includes(w)).length
    if (km > 15 || !shared) return []
    return [{ ...area, km, score: shared / theirs.length, open: area.status === 'operating' || area.status === null }]
  })
  return scored.sort((a, b) => b.score - a.score || Number(b.open) - Number(a.open) || a.km - b.km)[0] ?? null
}
