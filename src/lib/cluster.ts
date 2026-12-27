// Écarte les pistes et remontées des stations voisines : on garde le groupe d'un seul tenant le plus proche du centre.
import type { LngLat } from './types'

export const CLUSTER_GAP_M = 700
const NEAR_CENTER_M = 3000
const M = 111_320

function densify(line: LngLat[], step: number): LngLat[] {
  const out: LngLat[] = []
  line.forEach((p, i) => {
    if (i) {
      const a = line[i - 1]
      const n = Math.ceil(Math.hypot((p[0] - a[0]) * M * Math.cos((p[1] * Math.PI) / 180), (p[1] - a[1]) * M) / step)
      for (let k = 1; k < n; k++) out.push([a[0] + ((p[0] - a[0]) * k) / n, a[1] + ((p[1] - a[1]) * k) / n])
    }
    out.push(p)
  })
  return out
}

/** Pour chaque tracé : fait-il partie de la station centrée sur `center` ? */
export function mainCluster(shapes: LngLat[][], center: LngLat, gap = CLUSTER_GAP_M): boolean[] {
  if (!shapes.length) return []
  const k = M * Math.cos((center[1] * Math.PI) / 180)
  const points = shapes.map((s) => densify(s, 100).map(([x, y]) => [(x - center[0]) * k, (y - center[1]) * M] as const))
  const parent = shapes.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  const grid = new Map<string, { shape: number; p: readonly [number, number] }[]>()
  points.forEach((list, shape) => {
    for (const p of list) {
      const cx = Math.floor(p[0] / gap), cy = Math.floor(p[1] / gap)
      for (let x = cx - 1; x <= cx + 1; x++)
        for (let y = cy - 1; y <= cy + 1; y++)
          for (const other of grid.get(`${x},${y}`) ?? [])
            if (find(other.shape) !== find(shape) && Math.hypot(other.p[0] - p[0], other.p[1] - p[1]) <= gap) parent[find(other.shape)] = find(shape)
      const key = `${cx},${cy}`
      const cell = grid.get(key)
      if (cell) cell.push({ shape, p })
      else grid.set(key, [{ shape, p }])
    }
  })
  const groups = new Map<number, { size: number; distance: number }>()
  points.forEach((list, i) => {
    const g = groups.get(find(i)) ?? { size: 0, distance: Infinity }
    g.size += list.length
    for (const p of list) g.distance = Math.min(g.distance, Math.hypot(p[0], p[1]))
    groups.set(find(i), g)
  })
  const near = [...groups].filter(([, g]) => g.distance <= NEAR_CENTER_M)
  // un domaine plus gros mais plus loin du centre ne doit pas avaler une petite station voisine
  const score = (g: { size: number; distance: number }) => g.size / (1 + g.distance / 500) ** 2
  const best = near.length ? near.sort((a, b) => score(b[1]) - score(a[1]))[0][0] : [...groups].sort((a, b) => a[1].distance - b[1].distance)[0][0]
  return shapes.map((_, i) => find(i) === best)
}
