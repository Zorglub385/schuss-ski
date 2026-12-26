// Itinéraire à ski : pistes descendues, remontées montées, liaisons et chemins à pied.
import { walkable } from './navigation'
import type { OsmData } from './overpass'
import type { Difficulty, Domain, LngLat } from './types'

export type Level = 'verte' | 'bleue' | 'rouge' | 'noire'
export type Mode = 'ski' | 'lift' | 'walk' | 'push'

export interface Step {
  mode: Mode
  name: string
  instruction: string
  distanceM: number
  durationS: number
  coords: LngLat[]
}
export interface SkiRoute {
  steps: Step[]
  coordinates: LngLat[]
  distanceKm: number
  durationMin: number
  warnings: string[]
}

interface Edge {
  to: number
  mode: Mode
  d: number
  t: number
  name: string
  rank: number // difficulté 0-3 ; 4 inconnue ; -1 hors piste balisée
  unknownStatus: boolean
  lift?: { type: string; label: string; down?: boolean }
  coords?: LngLat[]
}
export interface SkiGraph {
  points: LngLat[]
  edges: Edge[][]
  lineOf: number[]
  grid: Map<string, number[]>
}

const RANK: Record<Difficulty, number> = { verte: 0, bleue: 1, rouge: 2, noire: 3, inconnue: 4 }
const SKI_SPEED = [4, 5, 5.5, 4, 3] // m/s
const WALK_SPEED = 1.1
const PUSH_MAX_M = 30
const OFF_TRACE = 4 // hors tracé cartographié : fortement pénalisé, pour suivre les chemins jusqu'au bout
const SNAP_M = 150
const CELL = 0.002

export function meters(a: LngLat, b: LngLat) {
  const k = Math.cos((a[1] * Math.PI) / 180)
  return Math.hypot((a[0] - b[0]) * 111_320 * k, (a[1] - b[1]) * 111_320)
}

function densify(coords: LngLat[], step = 25): LngLat[] {
  const out: LngLat[] = []
  coords.forEach((p, i) => {
    if (i) {
      const a = coords[i - 1]
      const n = Math.ceil(meters(a, p) / step)
      for (let k = 1; k < n; k++) out.push([a[0] + ((p[0] - a[0]) * k) / n, a[1] + ((p[1] - a[1]) * k) / n])
    }
    out.push(p)
  })
  return out
}

const cellsAround = (p: LngLat, radius: number) => {
  const nx = Math.ceil(radius / (111_320 * Math.cos((p[1] * Math.PI) / 180) * CELL))
  const ny = Math.ceil(radius / (111_320 * CELL))
  const x = Math.floor(p[0] / CELL), y = Math.floor(p[1] / CELL)
  const out: string[] = []
  for (let i = -nx; i <= nx; i++) for (let j = -ny; j <= ny; j++) out.push(`${x + i},${y + j}`)
  return out
}

/** Point le plus proche de chaque tracé dans le rayon. */
function nearby(g: SkiGraph, p: LngLat, radius: number) {
  const best = new Map<number, { node: number; d: number }>()
  for (const cell of cellsAround(p, radius))
    for (const node of g.grid.get(cell) ?? []) {
      const d = meters(p, g.points[node])
      const line = g.lineOf[node]
      if (d <= radius && d < (best.get(line)?.d ?? Infinity)) best.set(line, { node, d })
    }
  return [...best.values()]
}

export function buildSkiGraph(domain: Domain, data: OsmData): SkiGraph {
  const g: SkiGraph = { points: [], edges: [], lineOf: [], grid: new Map() }
  const keys = new Map<string, number>()
  let line = 0
  const node = (p: LngLat) => {
    const key = `${p[0].toFixed(5)},${p[1].toFixed(5)}`
    let id = keys.get(key)
    if (id === undefined) {
      id = g.points.length
      keys.set(key, id)
      g.points.push(p)
      g.edges.push([])
      g.lineOf.push(line)
      const cell = `${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`
      g.grid.set(cell, [...(g.grid.get(cell) ?? []), id])
    }
    return id
  }
  const add = (from: number, edge: Edge) => { if (from !== edge.to) g.edges[from].push(edge) }
  const ends: { node: number; radius: number }[] = []
  const byId = new Map(data.elements.filter((e) => e.type === 'way').map((e) => [e.id, e]))
  const tagsOf = (id: number) => byId.get(id)?.tags ?? {}

  for (const p of domain.pistes) {
    // le hors-piste n'est jamais proposé comme chemin
    if (p.status === 'closed' || p.status === 'temporary' || p.osm.some((id) => /freeride|extreme/.test(tagsOf(id)['piste:difficulty'] ?? '') || tagsOf(id)['piste:grooming'] === 'backcountry')) continue
    for (const segment of p.segments) {
      line++
      const ids = densify(segment).map(node)
      for (let i = 1; i < ids.length; i++) {
        const d = meters(g.points[ids[i - 1]], g.points[ids[i]])
        add(ids[i - 1], { to: ids[i], mode: 'ski', d, t: d / SKI_SPEED[RANK[p.difficulty]], name: p.name, rank: RANK[p.difficulty], unknownStatus: p.status !== 'open' })
      }
      ends.push({ node: ids[0], radius: 80 }, { node: ids[ids.length - 1], radius: 80 })
    }
  }

  for (const l of domain.lifts) {
    if (l.status === 'closed' || l.status === 'temporary' || l.coords.length < 2) continue
    line++
    const bottom = node(l.coords[0])
    const top = node(l.coords[l.coords.length - 1])
    const d = l.lengthM
    const speed = /gondola|cable|mixed/.test(l.type) ? 5 : l.type === 'magic_carpet' ? 0.7 : 2.3
    // 3 min d'attente supposée
    const t = (l.durationMin ? l.durationMin * 60 : d / speed) + 180
    const edge = { mode: 'lift' as const, d, t, name: l.name, rank: -1, unknownStatus: l.status !== 'open', lift: { type: l.type, label: l.typeLabel } }
    add(bottom, { ...edge, to: top, coords: l.coords })
    // convention OSM : télécabines et téléphériques circulent dans les deux sens, les autres montent seulement
    const twoWay = /gondola|cable/.test(l.type) ? !l.osm.some((id) => tagsOf(id).oneway === 'yes') : l.osm.some((id) => tagsOf(id).oneway === 'no')
    if (twoWay) add(top, { ...edge, lift: { ...edge.lift, down: true }, to: bottom, coords: [...l.coords].reverse() })
    ends.push({ node: bottom, radius: 120 }, { node: top, radius: 120 })
  }

  for (const el of data.elements) {
    if (el.type !== 'way' || !el.tags || !el.geometry) continue
    const connection = el.tags['piste:type'] === 'connection'
    if (el.tags['piste:type'] === 'downhill' || el.tags.aerialway || (!connection && !walkable(el.tags))) continue
    const coords = el.geometry.filter((p): p is { lat: number; lon: number } => !!p).map((p) => [p.lon, p.lat] as LngLat)
    if (coords.length < 2) continue
    line++
    const ids = densify(coords).map(node)
    const oneWay = connection ? el.tags['piste:oneway'] : (el.tags['oneway:foot'] ?? el.tags['foot:oneway'])
    const mode: Mode = connection ? 'push' : 'walk'
    for (let i = 1; i < ids.length; i++) {
      const d = meters(g.points[ids[i - 1]], g.points[ids[i]])
      const edge = { mode, d, t: d / (connection ? 2 : WALK_SPEED), name: el.tags.name ?? '', rank: -1, unknownStatus: false }
      if (oneWay !== '-1') add(ids[i - 1], { ...edge, to: ids[i] })
      if (oneWay !== 'yes') add(ids[i], { ...edge, to: ids[i - 1] })
    }
    if (connection) ends.push({ node: ids[0], radius: 80 }, { node: ids[ids.length - 1], radius: 80 })
  }

  // raccords aux extrémités seulement : on n'invente pas de traversée entre deux milieux de tracés
  for (const end of ends)
    for (const near of nearby(g, g.points[end.node], end.radius)) {
      // déjà raccordés par un nœud commun : pas de liaison en double
      if (g.edges[end.node].some((e) => g.lineOf[e.to] === g.lineOf[near.node])) continue
      const mode: Mode = near.d <= PUSH_MAX_M ? 'push' : 'walk'
      const edge = { mode, d: near.d, t: near.d / (mode === 'push' ? 1.5 : WALK_SPEED), name: '', rank: -1, unknownStatus: false }
      add(end.node, { ...edge, to: near.node })
      add(near.node, { ...edge, to: end.node })
    }
  return g
}

interface Item { node: number; cost: number }
function push(heap: Item[], item: Item) {
  let i = heap.push(item) - 1
  for (let p = (i - 1) >> 1; i > 0 && heap[p].cost > item.cost; i = p, p = (i - 1) >> 1) heap[i] = heap[p]
  heap[i] = item
}
function pop(heap: Item[]): Item {
  const first = heap[0], last = heap.pop()!
  if (heap.length) {
    let i = 0
    for (;;) {
      let c = 2 * i + 1
      if (c >= heap.length) break
      if (c + 1 < heap.length && heap[c + 1].cost < heap[c].cost) c++
      if (heap[c].cost >= last.cost) break
      heap[i] = heap[c]
      i = c
    }
    heap[i] = last
  }
  return first
}

/** `targets` : points d'arrivée acceptables (départs d'une piste, gare basse, service). */
export function skiRoute(g: SkiGraph, from: LngLat, targets: LngLat[], level: Level): SkiRoute | null {
  const max = RANK[level]
  const allowed = (e: Edge) => e.rank <= max || (level === 'noire' && e.rank === 4)
  const goals = new Map<number, number>()
  for (const target of targets)
    for (const n of nearby(g, target, SNAP_M)) if (n.d < (goals.get(n.node) ?? Infinity)) goals.set(n.node, n.d)
  const starts = nearby(g, from, SNAP_M)
  if (!starts.length || !goals.size) return null

  // marcher est pénalisé pour préférer le ski à durée comparable
  const cost = (e: Edge) => e.t * (e.mode === 'walk' ? 1.5 : 1)
  const dist = new Map<number, number>()
  const prev = new Map<number, { from: number; edge: Edge }>()
  const heap: Item[] = []
  for (const s of starts) {
    const c = (s.d / WALK_SPEED) * OFF_TRACE
    if (c < (dist.get(s.node) ?? Infinity)) { dist.set(s.node, c); push(heap, { node: s.node, cost: c }) }
  }
  let best: { node: number; cost: number } | null = null
  while (heap.length) {
    const cur = pop(heap)
    if (best && cur.cost >= best.cost) break
    if (cur.cost !== dist.get(cur.node)) continue
    const gap = goals.get(cur.node)
    if (gap !== undefined) {
      const total = cur.cost + (gap / WALK_SPEED) * OFF_TRACE
      if (!best || total < best.cost) best = { node: cur.node, cost: total }
    }
    for (const edge of g.edges[cur.node]) {
      if (!allowed(edge)) continue
      const next = cur.cost + cost(edge)
      if (next < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, next)
        prev.set(edge.to, { from: cur.node, edge })
        push(heap, { node: edge.to, cost: next })
      }
    }
  }
  if (!best) return null
  const path: { from: number; edge: Edge }[] = []
  for (let n = best.node; prev.has(n); n = prev.get(n)!.from) path.push(prev.get(n)!)
  path.reverse()
  const first = path.length ? path[0].from : best.node
  return describe(g, path, meters(from, g.points[first]), goals.get(best.node)!, level)
}

function describe(g: SkiGraph, path: { from: number; edge: Edge }[], startGap: number, endGap: number, level: Level): SkiRoute {
  const groups: { edge: Edge; d: number; t: number; coords: LngLat[] }[] = []
  for (const { from, edge } of path) {
    const coords = edge.coords ?? [g.points[from], g.points[edge.to]]
    const last = groups[groups.length - 1]
    const same = last && last.edge.mode === edge.mode && edge.mode !== 'lift' && (edge.mode !== 'ski' || last.edge.name === edge.name)
    if (same) { last.d += edge.d; last.t += edge.t; last.coords.push(...coords.slice(1)) }
    else groups.push({ edge, d: edge.d, t: edge.t, coords: [...coords] })
  }
  const steps: Step[] = []
  let skisOn = true
  const meter = (d: number) => `${Math.max(10, Math.round(d / 10) * 10)} m`
  for (const { edge, d, t, coords } of groups) {
    // les micro-raccords ne méritent pas une consigne
    if ((edge.mode === 'push' || edge.mode === 'walk') && d < 15) continue
    let text: string
    if (edge.mode === 'walk') {
      text = `${skisOn ? 'Déchaussez les skis, puis marchez' : 'Marchez'} ${meter(d)}${edge.name ? ` (${edge.name})` : ' (chemin ou liaison à vérifier sur place)'}.`
      skisOn = false
    } else {
      const on = skisOn ? '' : 'Rechaussez les skis. '
      skisOn = true
      if (edge.mode === 'ski') text = `${on}Descendez ${edge.name}${edge.rank < 4 ? ` (${['verte', 'bleue', 'rouge', 'noire'][edge.rank]})` : ' (difficulté inconnue)'}, ${meter(d)}.`
      else if (edge.mode === 'push') text = `${on}Restez chaussé : liaison de ${meter(d)} en glissant ou en poussant.`
      else if (/gondola|cable/.test(edge.lift!.type)) {
        text = `Déchaussez et prenez les skis à la main : ${edge.lift!.label.toLowerCase()} ${edge.name}.${edge.lift!.down ? ' En descente : vérifiez que la cabine accepte les passagers.' : ''}`
        skisOn = false
      }
      else text = `${on}${edge.lift!.label} ${edge.name} : gardez les skis aux pieds.`
    }
    steps.push({ mode: edge.mode, name: edge.name, instruction: text, distanceM: d, durationS: t, coords })
  }
  if (startGap > 15) steps.unshift({ mode: 'walk', name: '', instruction: `Rejoignez le départ du tracé à environ ${meter(startGap)} (non tracé).`, distanceM: startGap, durationS: startGap / WALK_SPEED, coords: [] })
  if (endGap > 15) steps.push({ mode: 'walk', name: '', instruction: `${skisOn ? 'Déchaussez les skis : ' : ''}la destination est à environ ${meter(endGap)} (non tracé).`, distanceM: endGap, durationS: endGap / WALK_SPEED, coords: [] })
  const used = path.map((p) => p.edge)
  const warnings = ['Les panneaux, les filets et les pisteurs priment sur cet itinéraire.']
  if (used.some((e) => e.unknownStatus)) warnings.unshift('Ouverture non confirmée : vérifiez le bulletin de la station avant de partir.')
  if (level === 'noire' && used.some((e) => e.rank === 4)) warnings.push('Cet itinéraire emprunte une piste de difficulté inconnue.')
  return {
    steps,
    coordinates: path.length ? [g.points[path[0].from], ...path.flatMap((p) => p.edge.coords?.slice(1) ?? [g.points[p.edge.to]])] : [],
    distanceKm: steps.reduce((a, s) => a + s.distanceM, 0) / 1000,
    durationMin: steps.reduce((a, s) => a + s.durationS, 0) / 60,
    warnings,
  }
}
