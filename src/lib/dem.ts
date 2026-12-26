// Altitudes lues dans les tuiles "terrarium" (mêmes données que le relief 3D)
import type { LngLat } from './types'

export const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
const Z = 13

export const tileXY = (lng: number, lat: number, z: number) => {
  const n = 2 ** z
  const r = (lat * Math.PI) / 180
  return [((lng + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n]
}

async function loadTile(x: number, y: number): Promise<ImageData> {
  const url = DEM_URL.replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y))
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new Error(`relief ${res.status}`)
  const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const c = document.createElement('canvas')
  c.width = bmp.width
  c.height = bmp.height
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bmp, 0, 0)
  return ctx.getImageData(0, 0, c.width, c.height)
}

export async function loadElevation(points: LngLat[]): Promise<(p: LngLat) => number> {
  if (!points.length) return () => NaN
  // toutes les tuiles du rectangle englobant : une remontée peut n'avoir que deux nœuds très éloignés
  const xy = points.map(([lng, lat]) => tileXY(lng, lat, Z))
  const range = (v: number[]) => {
    const lo = Math.floor(v.reduce((a, b) => Math.min(a, b)) - 0.01)
    const hi = Math.floor(v.reduce((a, b) => Math.max(a, b)) + 0.01)
    return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)
  }
  const need: string[] = []
  for (const x of range(xy.map((p) => p[0]))) for (const y of range(xy.map((p) => p[1]))) need.push(`${x}/${y}`)
  if (need.length > 120) return () => NaN
  const tiles = new Map<string, ImageData>()
  await Promise.all(
    need.map(async (k) => {
      const [x, y] = k.split('/').map(Number)
      try { tiles.set(k, await loadTile(x, y)) } catch { /* relief partiel : autres tuiles utilisables */ }
    }),
  )
  const px = (gx: number, gy: number) => {
    const t = tiles.get(`${Math.floor(gx / 256)}/${Math.floor(gy / 256)}`)
    if (!t) return NaN
    const i = ((gy % 256) * 256 + (gx % 256)) * 4
    return t.data[i] * 256 + t.data[i + 1] + t.data[i + 2] / 256 - 32768
  }
  return ([lng, lat]) => {
    const [x, y] = tileXY(lng, lat, Z)
    const fx = x * 256 - 0.5
    const fy = y * 256 - 0.5
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const tx = fx - x0
    const ty = fy - y0
    const v = [px(x0, y0), px(x0 + 1, y0), px(x0, y0 + 1), px(x0 + 1, y0 + 1)]
    if (v.some((n) => !Number.isFinite(n))) return NaN
    const [a, b, c, d] = v
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty
  }
}
