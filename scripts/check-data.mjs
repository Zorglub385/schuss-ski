// Robot de contrôle : passe les données de chaque station dans le moteur de l'application.
//   node scripts/check-data.mjs              rapport sur toutes les stations
//   node scripts/check-data.mjs ax guzet     seulement celles-ci
//   node scripts/check-data.mjs --protect    remet l'ancienne version d'une station qui s'est effondrée
// Le rapport est écrit dans data-report.md.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { loader, root } from './load-ts.mjs'

// l'altitude vient d'un service en ligne : inutile pour ces contrôles
const loadTs = loader({ './dem': { loadElevation: async () => () => 2000 } })
const { analyze } = loadTs('src/lib/analyze.ts')
const { parseStation } = loadTs('src/lib/station.ts')
const { buildSkiGraph, pisteEntries, meters } = loadTs('src/lib/skiroute.ts')

const args = process.argv.slice(2)
const protect = args.includes('--protect')
const only = args.filter((a) => !a.startsWith('--'))
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'))
const previous = (file) => {
  try { return execFileSync('git', ['show', `HEAD:${file}`], { cwd: root, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString() } catch { return null }
}
const isTrail = (e) => !!e.tags?.aerialway || /^(downhill|nordic)$/.test(e.tags?.['piste:type'] ?? '')
const trails = (data) => data.elements.filter((e) => e.type === 'way' && isTrail(e))

/** Nœuds atteignables depuis les départs donnés, en suivant le sens des arêtes. */
function reach(edges, starts) {
  const seen = new Set(starts)
  const stack = [...starts]
  while (stack.length) for (const next of edges[stack.pop()]) if (!seen.has(next)) { seen.add(next); stack.push(next) }
  return seen
}

/** Part des pistes que l'on peut rejoindre depuis une remontée, puis quitter pour en reprendre une. */
function connectivity(domain, data) {
  const graph = buildSkiGraph(domain, data)
  const forward = graph.edges.map((list) => list.map((e) => e.to))
  const backward = graph.edges.map(() => [])
  forward.forEach((list, from) => list.forEach((to) => backward[to].push(from)))
  const nodeAt = new Map(graph.points.map((p, i) => [`${p[0].toFixed(5)},${p[1].toFixed(5)}`, i]))
  const node = (p) => nodeAt.get(`${p[0].toFixed(5)},${p[1].toFixed(5)}`)
  const usable = domain.lifts.filter((l) => l.coords.length > 1)
  const fromLifts = reach(forward, usable.map((l) => node(l.coords.at(-1))).filter((n) => n !== undefined))
  const toLifts = reach(backward, usable.map((l) => node(l.coords[0])).filter((n) => n !== undefined))
  const pistes = domain.pistes.filter((p) => p.named && p.segments.length && p.status !== 'closed')
  const cut = pistes.filter((p) => {
    const entry = pisteEntries(p).map(node)
    const exit = p.segments.map((s) => node(s.at(-1)))
    return !entry.some((n) => fromLifts.has(n)) || !exit.some((n) => toLifts.has(n))
  })
  return { total: pistes.length, cut: cut.map((p) => p.name) }
}

const stations = fs.readdirSync(path.join(root, 'src/stations')).filter((f) => f.endsWith('.json'))
  .map((f) => parseStation(readJson(`src/stations/${f}`)))
  .filter((s) => !only.length || only.includes(s.id))
  .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
const index = readJson('public/data/index.json')
const results = []
const ids = new Map()

for (const station of stations) {
  const file = `public/data/${station.id}.json`
  const r = { id: station.id, name: station.name, errors: [], warnings: [] }
  results.push(r)
  try {
    if (!fs.existsSync(path.join(root, file))) { r.errors.push('aucune donnée téléchargée'); continue }
    let data = readJson(file)
    const before = previous(file)
    if (before) {
      const old = trails(JSON.parse(before)).length
      const now = trails(data).length
      if (old >= 10 && now < old * 0.6) {
        r.errors.push(`chute brutale : ${old} tracés avant, ${now} maintenant${protect ? ' (ancienne version conservée)' : ''}`)
        if (protect) { fs.writeFileSync(path.join(root, file), before); data = JSON.parse(before) }
      }
    }
    const age = Math.round((Date.now() - data.fetchedAt) / 86_400_000)
    if (age > 21) r.warnings.push(`données vieilles de ${age} jours`)

    const domain = await analyze(data, station)
    const named = domain.pistes.filter((p) => p.named).length
    r.pistes = named
    r.lifts = domain.lifts.length
    ids.set(station.id, new Set(trails(data).filter((e) => !data.bbox || inside(e, data.bbox)).map((e) => e.id)))

    if (!named) r.errors.push('aucune piste nommée')
    else if (named < 5) r.warnings.push(`seulement ${named} pistes nommées`)
    if (!domain.lifts.length && !station.nordic) r.errors.push('aucune remontée')

    const points = [...domain.lifts.map((l) => l.coords), ...domain.pistes.flatMap((p) => p.segments)].flat()
    if (points.length) {
      const gap = Math.min(...points.map((p) => meters(p, station.center)))
      if (gap > 1500) r.warnings.push(`centre à ${(gap / 1000).toFixed(1)} km du domaine : vérifier « center »`)
    }

    // chiffres officiels, facultatifs : "expected": { "pistes": 80, "lifts": 18 } dans le fichier de la station
    for (const [key, label] of [['pistes', 'pistes'], ['lifts', 'remontées']]) {
      const want = station.expected?.[key]
      if (want && Math.abs(r[key] - want) / want > 0.25) r.warnings.push(`${r[key]} ${label} au lieu d’environ ${want}`)
    }

    if (!station.nordic && domain.lifts.length) {
      const { total, cut } = connectivity(domain, data)
      r.reachable = total ? Math.round((1 - cut.length / total) * 100) : 0
      if (total && r.reachable < 70) r.warnings.push(`itinéraires : ${cut.length} pistes sur ${total} mal reliées (${cut.slice(0, 4).join(', ')}…)`)
    }
  } catch (error) {
    r.errors.push(`le moteur échoue : ${String(error.message ?? error).slice(0, 100)}`)
  }
}

function inside(element, [s, w, n, e]) {
  return element.geometry?.some((p) => p && p.lat >= s && p.lat <= n && p.lon >= w && p.lon <= e)
}

// deux stations qui montrent le même domaine : l'une a probablement avalé sa voisine
for (const a of results) {
  const mine = ids.get(a.id)
  if (!mine?.size) continue
  for (const b of results) {
    const other = ids.get(b.id)
    if (a === b || !other?.size) continue
    const shared = [...mine].filter((id) => other.has(id)).length / mine.size
    const linked = stations.find((s) => s.id === a.id).linkedWith?.includes(b.id)
    if (shared > 0.6 && !linked) a.warnings.push(`${Math.round(shared * 100)} % des tracés communs avec ${b.name}`)
  }
}

if (protect) {
  for (const r of results) {
    if (r.errors.some((e) => e.includes('ancienne version'))) index[r.id] = { ...index[r.id], error: 'mise à jour refusée par le contrôle', pistes: undefined, date: undefined }
  }
  fs.writeFileSync(path.join(root, 'public/data/index.json'), JSON.stringify(index, null, 1) + '\n')
}

const bad = results.filter((r) => r.errors.length)
const doubtful = results.filter((r) => !r.errors.length && r.warnings.length)
const line = (r) => `| ${r.errors.length ? '❌' : r.warnings.length ? '⚠️' : '✅'} | ${r.name} | ${r.pistes ?? '–'} | ${r.lifts ?? '–'} | ${r.reachable === undefined ? '–' : `${r.reachable} %`} | ${[...r.errors, ...r.warnings].join(' ; ')} |`
const report = `## Contrôle des stations

${results.length} stations : **${bad.length} en erreur**, **${doubtful.length} à vérifier**, ${results.length - bad.length - doubtful.length} correctes.

| | Station | Pistes | Remontées | Pistes reliées | Remarques |
| --- | --- | --- | --- | --- | --- |
${[...bad, ...doubtful, ...results.filter((r) => !r.errors.length && !r.warnings.length)].map(line).join('\n')}
`
fs.writeFileSync(path.join(root, 'data-report.md'), report)
console.log(report)
