// Limite automatique d'une station : enveloppe des éléments connus + marge en mètres.
// La même géométrie sert à la carte, au paquet hors ligne et au contrôle des itinéraires.
// Elle ne dit jamais qu'un terrain est praticable : un itinéraire suit toujours un réseau cartographié.
import { isInsideBounds, isInsidePolygon, type GeoBounds, type GeoPolygon } from './geo'
import type { LngLat } from './types'

export interface BoundaryConfig {
  strategy: 'station-footprint'
  marginMeters: number
  minMarginMeters: number
  maxMarginMeters: number
  geometryVersion: number
}

export const DEFAULT_BOUNDARY: BoundaryConfig = {
  strategy: 'station-footprint',
  marginMeters: 1500,
  minMarginMeters: 1000,
  maxMarginMeters: 3000,
  geometryVersion: 1,
}

/** Étendue (plus grande distance entre deux points) pour laquelle la marge vaut `marginMeters`. */
export const REFERENCE_EXTENT_M = 8000
/** Les services et accès situés à moins de cette distance des pistes et remontées font partie de l'emprise. */
export const NEARBY_M = 500

export interface Boundary {
  polygon: GeoPolygon
  bounds: GeoBounds
  marginMeters: number
  extentMeters: number
  geometryVersion: number
}

type XY = [number, number]
const M_PER_DEG = 111_320
const CIRCLE_STEPS = 48

const finite = (p: LngLat) => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90

/** Projection locale en mètres, suffisante à l'échelle d'une station. */
function projection(points: LngLat[]) {
  const lat0 = points.reduce((a, p) => a + p[1], 0) / points.length
  const lon0 = points.reduce((a, p) => a + p[0], 0) / points.length
  const kx = M_PER_DEG * Math.cos((lat0 * Math.PI) / 180)
  return {
    to: ([x, y]: LngLat): XY => [(x - lon0) * kx, (y - lat0) * M_PER_DEG],
    from: ([x, y]: XY): LngLat => [lon0 + x / kx, lat0 + y / M_PER_DEG],
  }
}

/** Enveloppe convexe (chaîne monotone), sens trigonométrique, non refermée. */
function hull(points: XY[]): XY[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 3) return p
  const cross = (o: XY, a: XY, b: XY) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: XY[]) => {
    const out: XY[] = []
    for (const q of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop()
      out.push(q)
    }
    out.pop()
    return out
  }
  return [...half(p), ...half(p.reverse())]
}

/** Enveloppe des points agrandie d'au moins `margin` mètres. */
function buffered(points: XY[], margin: number): XY[] {
  // rayon circonscrit : le polygone ne passe jamais à moins de `margin` de l'emprise
  const r = margin / Math.cos(Math.PI / CIRCLE_STEPS)
  const ring: XY[] = []
  for (const [x, y] of hull(points))
    for (let i = 0; i < CIRCLE_STEPS; i++) {
      const a = (2 * Math.PI * i) / CIRCLE_STEPS
      ring.push([x + r * Math.cos(a), y + r * Math.sin(a)])
    }
  return hull(ring)
}

export function adaptiveMargin(extentMeters: number, config: BoundaryConfig): number {
  const scaled = config.marginMeters * Math.sqrt(Math.max(0, extentMeters) / REFERENCE_EXTENT_M)
  return Math.round(Math.min(config.maxMarginMeters, Math.max(config.minMarginMeters, scaled)) / 50) * 50
}

/**
 * `core` : points des pistes et remontées. `nearby` : services et accès, retenus seulement près du cœur.
 * Renvoie null sans piste ni remontée : la navigation reste alors fermée.
 */
export function buildBoundary(core: LngLat[], nearby: LngLat[], config: BoundaryConfig): Boundary | null {
  const base = core.filter(finite)
  if (base.length < 2) return null
  const pr = projection(base)
  const corePoints = base.map(pr.to)
  const close = (ring: XY[]): GeoPolygon => {
    const poly = ring.map(pr.from)
    return [...poly, poly[0]]
  }
  const reach = close(buffered(corePoints, NEARBY_M))
  const footprint = hull([...corePoints, ...nearby.filter((p) => finite(p) && isInsidePolygon(p, reach)).map(pr.to)])
  let extent = 0
  for (const a of footprint) for (const b of footprint) extent = Math.max(extent, Math.hypot(a[0] - b[0], a[1] - b[1]))
  const marginMeters = adaptiveMargin(extent, config)
  const polygon = close(buffered(footprint, marginMeters))
  return { polygon, bounds: boundsOf(polygon), marginMeters, extentMeters: Math.round(extent), geometryVersion: config.geometryVersion }
}

export function boundsOf(points: LngLat[]): GeoBounds {
  let s = 90, w = 180, n = -90, e = -180
  for (const [x, y] of points) {
    s = Math.min(s, y); n = Math.max(n, y); w = Math.min(w, x); e = Math.max(e, x)
  }
  return [s, w, n, e]
}

export function expandBounds([s, w, n, e]: GeoBounds, meters: number): GeoBounds {
  const dLat = meters / M_PER_DEG
  const dLon = meters / (M_PER_DEG * Math.cos((((s + n) / 2) * Math.PI) / 180))
  return [s - dLat, w - dLon, n + dLat, e + dLon]
}

/** Vrai si au moins un point est dans la zone de recherche : écarte une station voisine. */
export const touchesBounds = (points: LngLat[], bounds: GeoBounds) => points.some((p) => isInsideBounds(p, bounds))
