// Robot de données : télécharge OpenStreetMap pour chaque station et écrit public/data/<id>.json.
// Lancé par GitHub Actions (.github/workflows/data.yml). Usage : node scripts/fetch-data.mjs [id…]
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ts = require('typescript-api')
const root = path.join(path.dirname(new URL(import.meta.url).pathname), '..')

const cache = new Map()
function loadTs(file) {
  if (cache.has(file)) return cache.get(file)
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
  const mod = { exports: {} }
  cache.set(file, mod.exports)
  new Function('require', 'module', 'exports', js)((id) => (id.startsWith('.') ? loadTs(path.join(path.dirname(file), `${id}.ts`)) : require(id)), mod, mod.exports)
  return mod.exports
}
const { query } = loadTs(path.join(root, 'src/lib/overpass.ts'))
const { mainCluster } = loadTs(path.join(root, 'src/lib/cluster.ts'))
const { boundsOf, expandBounds } = loadTs(path.join(root, 'src/lib/boundary.ts'))

const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter']
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms))

async function overpass(q) {
  let last
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt) await sleep(20_000 * attempt)
    try {
      const response = await fetch(SERVERS[attempt % SERVERS.length], {
        method: 'POST',
        body: new URLSearchParams({ data: q }),
        headers: { 'User-Agent': 'schuss-ski data robot (https://github.com/Zorglub385/schuss-ski)' },
        signal: AbortSignal.timeout(180_000),
      })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const json = await response.json()
      if (/runtime error|timed out|out of memory/i.test(json.remark ?? '')) throw new Error(json.remark)
      return json.elements
    } catch (error) { last = error }
  }
  throw last
}

const coords = (list) => (list ?? []).filter(Boolean).map((p) => [p.lon, p.lat])
const linesOf = (el) => (el.type === 'way' ? [coords(el.geometry)] : (el.members ?? []).map((m) => coords(m.geometry))).filter((l) => l.length > 1)

/** Pistes et remontées d'une zone large : seul le domaine d'un seul tenant proche du centre est gardé. */
async function footprint(station) {
  const [lon, lat] = station.center
  const box = [lat - 0.09, lon - 0.13, lat + 0.09, lon + 0.13].join(',')
  const types = station.nordic ? 'downhill|nordic' : 'downhill'
  const elements = await overpass(`[out:json][timeout:120];(way["piste:type"~"^(${types})$"](${box});relation["piste:type"~"^(${types})$"](${box});way["aerialway"]["aerialway"!~"^(station|pylon|goods|zip_line)$"](${box}););out body geom;`)
  const shapes = elements.flatMap((el) => linesOf(el).map((line) => ({ line, lift: !!el.tags?.aerialway })))
  const keep = mainCluster(shapes.map((s) => s.line), station.center, station.clusterGapMeters)
  const kept = shapes.filter((_, i) => keep[i])
  if (!kept.length) return null
  return { bbox: boundsOf(kept.flatMap((s) => s.line)), pistes: kept.filter((s) => !s.lift).length, lifts: kept.filter((s) => s.lift).length, ignored: shapes.length - kept.length }
}

const round = (n) => Math.round(n * 1e6) / 1e6
const point = (p) => p && { lat: round(p.lat), lon: round(p.lon) }
const slim = (el) => {
  const out = { ...el }
  delete out.bounds
  if (out.geometry) delete out.nodes // la géométrie suffit
  if (out.lat !== undefined) { out.lat = round(out.lat); out.lon = round(out.lon) }
  if (out.geometry) out.geometry = out.geometry.map(point)
  if (out.members) out.members = out.members.map((m) => ({ ...m, geometry: m.geometry?.map(point) }))
  return out
}

const dir = path.join(root, 'public/data')
fs.mkdirSync(dir, { recursive: true })
const indexFile = path.join(dir, 'index.json')
const index = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : {}
const only = process.argv.slice(2)
const stations = fs.readdirSync(path.join(root, 'src/stations')).filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(fs.readFileSync(path.join(root, 'src/stations', f), 'utf8')))
  .filter((s) => !only.length || only.includes(s.id))
  // les stations sans données d'abord ; celles déjà faites aujourd'hui sont sautées (relance après des échecs)
  .sort((a, b) => Number(!!index[a.id]?.date) - Number(!!index[b.id]?.date))
const today = new Date().toISOString().slice(0, 10)

let failures = 0
for (const station of stations) {
  if (!only.length && index[station.id]?.date === today && !index[station.id].error) continue
  try {
    const found = await footprint(station)
    if (!found) {
      // on garde l'ancien fichier : une réponse vide est plus probablement une erreur qu'une station rasée
      index[station.id] = { ...index[station.id], error: 'aucune piste ni remontée près du centre' }
      console.log(`${station.id} : RIEN TROUVÉ`)
      continue
    }
    await sleep(3000)
    const elements = await overpass(query(expandBounds(found.bbox, 1500), station.nordic).replace('timeout:90', 'timeout:150'))
    const bbox = found.bbox.map(round)
    const data = { fetchedAt: Date.now(), bbox, // les sommets sans étiquette doublent la géométrie des chemins
    elements: elements.filter((el) => el.type !== 'node' || el.tags).map(slim) }
    const text = JSON.stringify(data)
    fs.writeFileSync(path.join(dir, `${station.id}.json`), text)
    index[station.id] = { pistes: found.pistes, lifts: found.lifts, ignored: found.ignored, bbox, kb: Math.round(text.length / 1024), date: new Date().toISOString().slice(0, 10) }
    console.log(`${station.id} : ${found.pistes} pistes, ${found.lifts} remontées, ${index[station.id].kb} Ko (${found.ignored} tracés voisins écartés)`)
  } catch (error) {
    failures++
    index[station.id] = { ...index[station.id], error: String(error.message ?? error).slice(0, 120) }
    console.log(`${station.id} : ÉCHEC ${error.message}`)
  }
  fs.writeFileSync(indexFile, JSON.stringify(index, null, 1) + '\n')
  await sleep(5000)
}
fs.writeFileSync(indexFile, JSON.stringify(index, null, 1) + '\n')
if (failures > stations.length / 2) process.exit(1)
