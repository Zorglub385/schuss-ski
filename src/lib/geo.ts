import type { LngLat } from './types'

/** Enveloppe géographique de sécurité d'une station : [sud, ouest, nord, est]. */
export type GeoBounds = [number, number, number, number]
export type GeoPolygon = LngLat[]

export function isValidBounds(bounds: GeoBounds): boolean {
  if (!Array.isArray(bounds) || bounds.length !== 4) return false
  const [south, west, north, east] = bounds
  return [south, west, north, east].every(Number.isFinite) && south >= -90 && north <= 90 && west >= -180 && east <= 180 && south < north && west < east
}

const validity = new WeakMap<GeoPolygon, boolean>()

/** Résultat mémorisé par polygone (supposé non modifié) : le contrôle est en O(n²). */
export function isValidPolygon(polygon: GeoPolygon): boolean {
  if (!Array.isArray(polygon)) return false
  let valid = validity.get(polygon)
  if (valid === undefined) validity.set(polygon, (valid = checkPolygon(polygon)))
  return valid
}

function checkPolygon(polygon: GeoPolygon): boolean {
  if (!Array.isArray(polygon) || polygon.length < 4) return false
  if (!polygon.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90)) return false
  const first = polygon[0], last = polygon[polygon.length - 1]
  if (first[0] !== last[0] || first[1] !== last[1]) return false
  let twiceArea = 0
  for (let i = 1; i < polygon.length; i++) twiceArea += polygon[i - 1][0] * polygon[i][1] - polygon[i][0] * polygon[i - 1][1]
  if (Math.abs(twiceArea) < 1e-12) return false
  const intersects = (a: LngLat, b: LngLat, c: LngLat, d: LngLat) => {
    const orient = (p: LngLat, q: LngLat, r: LngLat) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    const o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b)
    return o1 * o2 < 0 && o3 * o4 < 0
  }
  const n = polygon.length - 1
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (j === i || j === i + 1 || (i === 0 && j === n - 1)) continue
    if (intersects(polygon[i], polygon[i + 1], polygon[j], polygon[j + 1])) return false
  }
  return true
}

export function isInsideBounds(point: LngLat, bounds: GeoBounds, marginMeters = 0): boolean {
  if (!isValidBounds(bounds) || !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) || !Number.isFinite(marginMeters) || marginMeters < 0) return false
  const [south, west, north, east] = bounds
  const latMargin = marginMeters / 111_320
  const midLat = (south + north) / 2
  const lonMargin = marginMeters / Math.max(1, 111_320 * Math.cos(midLat * Math.PI / 180))
  return point[1] >= south - latMargin && point[1] <= north + latMargin && point[0] >= west - lonMargin && point[0] <= east + lonMargin
}

/** Test point-in-polygon (ray casting). Une frontière est considérée comme incluse. */
export function isInsidePolygon(point: LngLat, polygon: GeoPolygon): boolean {
  if (!isValidPolygon(polygon) || !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) return false
  const [x, y] = point
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i], [xj, yj] = polygon[j]
    const cross = (x - xi) * (yj - yi) - (y - yi) * (xj - xi)
    if (Math.abs(cross) < 1e-12 && x >= Math.min(xi, xj) - 1e-12 && x <= Math.max(xi, xj) + 1e-12 && y >= Math.min(yi, yj) - 1e-12 && y <= Math.max(yi, yj) + 1e-12) return true
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function segmentWithinPolygon(a: LngLat, b: LngLat, polygon: GeoPolygon): boolean {
  if (!isInsidePolygon(a, polygon) || !isInsidePolygon(b, polygon)) return false
  const cuts = [0, 1]
  const cross = (u: LngLat, v: LngLat) => u[0] * v[1] - u[1] * v[0]
  const r: LngLat = [b[0] - a[0], b[1] - a[1]]
  for (let i = 1; i < polygon.length; i++) {
    const c = polygon[i - 1], d = polygon[i]
    const edge: LngLat = [d[0] - c[0], d[1] - c[1]]
    const denominator = cross(r, edge)
    if (Math.abs(denominator) < 1e-14) continue
    const offset: LngLat = [c[0] - a[0], c[1] - a[1]]
    const t = cross(offset, edge) / denominator
    const u = cross(offset, r) / denominator
    if (t > 1e-10 && t < 1 - 1e-10 && u >= -1e-10 && u <= 1 + 1e-10) cuts.push(t)
  }
  cuts.sort((x, y) => x - y)
  for (let i = 1; i < cuts.length; i++) {
    const t = (cuts[i - 1] + cuts[i]) / 2
    if (!isInsidePolygon([a[0] + r[0] * t, a[1] + r[1] * t], polygon)) return false
  }
  return true
}

/** Échoue volontairement sans polygone de limite valide. */
export function routeWithinArea(coordinates: LngLat[], polygon?: GeoPolygon): boolean {
  if (!polygon || !isValidPolygon(polygon) || !Array.isArray(coordinates) || coordinates.length < 2) return false
  return coordinates.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) && coordinates.slice(1).every((p, i) => segmentWithinPolygon(coordinates[i], p, polygon))
}

/** Contrôle conservé pour les tests et les vues qui n'ont qu'une enveloppe. */
export function routeWithinBounds(coordinates: LngLat[], bounds: GeoBounds, marginMeters = 0): boolean {
  return Array.isArray(coordinates) && coordinates.length >= 2 && coordinates.every((p) => isInsideBounds(p, bounds, marginMeters))
}
