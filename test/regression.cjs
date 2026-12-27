const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript-api')

function loadTs(relativePath, mocks = {}) {
  const file = path.join(__dirname, '..', relativePath)
  const source = fs.readFileSync(file, 'utf8')
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText
  const mod = { exports: {} }
  const localRequire = (id) => {
    if (Object.prototype.hasOwnProperty.call(mocks, id)) return mocks[id]
    if (id.startsWith('.')) return loadTs(path.join(path.dirname(relativePath), `${id}.ts`), mocks)
    return require(id)
  }
  new Function('require', 'module', 'exports', js)(localRequire, mod, mod.exports)
  return mod.exports
}

const rad = Math.PI / 180
function metres(a, b) {
  const dLat = (b[1] - a[1]) * rad
  const dLon = (b[0] - a[0]) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h))
}
const turf = {
  distance: (a, b, o) => metres(a, b) / (o?.units === 'meters' ? 1 : 1000),
  lineString: (coordinates) => ({ geometry: { coordinates } }),
  length: (line, o) => line.geometry.coordinates.slice(1).reduce((n, p, i) => n + metres(line.geometry.coordinates[i], p), 0) / (o?.units === 'meters' ? 1 : 1000),
  bearing: (a, b) => (Math.atan2(Math.sin((b[0] - a[0]) * rad) * Math.cos(b[1] * rad), Math.cos(a[1] * rad) * Math.sin(b[1] * rad) - Math.sin(a[1] * rad) * Math.cos(b[1] * rad) * Math.cos((b[0] - a[0]) * rad)) / rad + 360) % 360,
  along: (line, distance) => {
    const pts = line.geometry.coordinates
    let left = distance
    for (let i = 1; i < pts.length; i++) {
      const d = metres(pts[i - 1], pts[i])
      if (left <= d) {
        const t = d ? left / d : 0
        return { geometry: { coordinates: [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t] } }
      }
      left -= d
    }
    return { geometry: { coordinates: pts[pts.length - 1] } }
  },
}
const dem = { loadElevation: async () => ([, lat]) => 2200 + (lat - 42.7) * 10000 }
const analyzeLib = loadTs('src/lib/analyze.ts', { '@turf/turf': turf, './dem': dem })
const navLib = loadTs('src/lib/navigation.ts')
const overpassLib = loadTs('src/lib/overpass.ts')
const liveLib = loadTs('src/lib/live.ts', { './overpass': { saveMeta: async () => {}, readMeta: async () => undefined } })
const demLib = loadTs('src/lib/dem.ts')
const geoLib = loadTs('src/lib/geo.ts')

const way = (id, tags, coords) => ({ type: 'way', id, tags, geometry: coords.map(([lon, lat]) => ({ lon, lat })) })
const baseCoords = [[1.8, 42.72], [1.805, 42.71], [1.81, 42.7]]
const station = { id: 'ax', name: 'Ax 3 Domaines', lifts: [] }

 test('cycle de vie : abandoned/disused/demolished sont exclus, les valeurs négatives ne le sont pas', () => {
  const f = analyzeLib.lifecycleAbandoned
  assert.equal(f({ abandoned: 'yes' }), true)
  assert.equal(f({ 'disused:aerialway': 'chair_lift' }), true)
  assert.equal(f({ 'abandoned:aerialway': 'no' }), false)
  assert.equal(f({ demolished: 'no' }), false)
  assert.equal(f({ 'razed:building': 'yes' }), true)
})

test('neige de culture : les valeurs négatives ne sont pas interprétées comme positives', () => {
  assert.equal(analyzeLib.yesNo('yes'), true)
  assert.equal(analyzeLib.yesNo('true'), true)
  assert.equal(analyzeLib.yesNo('no'), false)
  assert.equal(analyzeLib.yesNo('false'), false)
  assert.equal(analyzeLib.yesNo('0'), false)
  assert.equal(analyzeLib.yesNo('unknown'), null)
  assert.equal(analyzeLib.yesNo(undefined), null)
})

test('statuts : fermé prioritaire, statut inconnu jamais transformé en ouvert', () => {
  assert.equal(analyzeLib.operationalStatus({ status: 'closed' }), 'closed')
  assert.equal(analyzeLib.operationalStatus({ status: 'temporarily closed' }), 'temporary')
  assert.equal(analyzeLib.operationalStatus({ status: 'abandoned' }), 'abandoned')
  assert.equal(analyzeLib.operationalStatus({}), 'unknown')
  assert.equal(analyzeLib.operationalStatus({ 'construction:aerialway': 'chair_lift' }), 'planned')
  assert.equal(analyzeLib.operationalStatus({ 'construction:aerialway': 'no' }), 'unknown')
})

test('analyse : les remontées abandonnées/désaffectées et pistes abandonnées sont écartées', async () => {
  const data = { fetchedAt: 123, elements: [
    way(1, { aerialway: 'chair_lift', name: 'Télésiège actif' }, baseCoords),
    way(2, { aerialway: 'chair_lift', name: 'Ancien télésiège', abandoned: 'yes' }, baseCoords),
    way(3, { aerialway: 'chair_lift', name: 'Ancien téléski', 'disused:aerialway': 'chair_lift' }, baseCoords),
    way(4, { aerialway: 'chair_lift', name: 'Non abandonné', 'abandoned:aerialway': 'no' }, baseCoords),
    way(5, { 'piste:type': 'downhill', name: 'Piste active', 'piste:difficulty': 'easy' }, baseCoords),
    way(6, { 'piste:type': 'downhill', name: 'Piste supprimée', abandoned: 'yes' }, baseCoords),
    { type: 'node', id: 7, lon: 1.804, lat: 42.71, tags: { amenity: 'restaurant', name: 'Restaurant test' } },
    { type: 'node', id: 8, lon: 1.805, lat: 42.711, tags: { amenity: 'toilets', name: 'Toilettes test' } },
  ] }
  const d = await analyzeLib.analyze(data, station)
  assert.deepEqual(d.lifts.map((x) => x.name).sort(), ['Non abandonné', 'Télésiège actif'])
  assert.deepEqual(d.pistes.map((x) => x.name), ['Piste active'])
  assert.deepEqual(d.pois.map((x) => x.category).sort(), ['restaurant', 'toilets'])
  assert.equal(d.excludedLifecycle, 3)
})


test('analyse : une valeur inconnue de pinces ne devient pas « fixe »', async () => {
  const d = await analyzeLib.analyze({ fetchedAt: 1, elements: [
    way(90, { aerialway: 'chair_lift', name: 'Pinces inconnues', 'aerialway:detachable': 'unknown' }, baseCoords),
    way(91, { aerialway: 'chair_lift', name: 'Débrayable', 'aerialway:detachable': 'yes' }, baseCoords),
    way(92, { aerialway: 'chair_lift', name: 'Fixe', 'aerialway:detachable': 'no' }, baseCoords),
  ] }, station)
  assert.equal(d.lifts.find((l) => l.name === 'Pinces inconnues').detachable, null)
  assert.equal(d.lifts.find((l) => l.name === 'Débrayable').detachable, true)
  assert.equal(d.lifts.find((l) => l.name === 'Fixe').detachable, false)
})

test('couleurs remontées : une pince inconnue reste grise et ne ressemble pas à un siège fixe', () => {
  const base = { type: 'chair_lift', year: 2000, capacity: 1200 }
  assert.equal(analyzeLib.liftColor({ ...base, detachable: true }, 'type'), '#38BDF8')
  assert.equal(analyzeLib.liftColor({ ...base, detachable: false }, 'type'), '#A78BFA')
  assert.equal(analyzeLib.liftColor({ ...base, detachable: null }, 'type'), '#64748B')
  assert.equal(analyzeLib.liftColor({ ...base, year: undefined }, 'age'), '#64748B')
  assert.equal(analyzeLib.liftColor({ ...base, capacity: undefined }, 'debit'), '#64748B')
})

test('remontées : capacité, occupation et durée refusent les valeurs invalides', async () => {
  const d = await analyzeLib.analyze({ fetchedAt: 1, elements: [
    way(901, { aerialway: 'chair_lift', name: 'Données invalides', 'aerialway:capacity': '-20', 'aerialway:occupancy': '0', 'aerialway:duration': '1:90' }, baseCoords),
    way(902, { aerialway: 'chair_lift', name: 'Données valides', 'aerialway:capacity': '1800', 'aerialway:occupancy': '6', 'aerialway:duration': '5:30' }, baseCoords),
  ] }, station)
  const invalid = d.lifts.find((l) => l.name === 'Données invalides')
  const valid = d.lifts.find((l) => l.name === 'Données valides')
  assert.equal(invalid.capacity, undefined)
  assert.equal(invalid.occupancy, undefined)
  assert.equal(invalid.durationMin, undefined)
  assert.equal(valid.capacity, 1800)
  assert.equal(valid.occupancy, 6)
  assert.equal(valid.durationMin, 5.5)
})

test('neige de culture : une piste partiellement documentée reste inconnue si aucun tronçon n’est positif', async () => {
  const knownNo = way(911, { 'piste:type': 'downhill', name: 'Piste partielle', 'piste:difficulty': 'easy', 'piste:snowmaking': 'no' }, baseCoords)
  const unknown = way(912, { 'piste:type': 'downhill', name: 'Piste partielle', 'piste:difficulty': 'easy' }, [[1.81, 42.7], [1.815, 42.69]])
  const d = await analyzeLib.analyze({ fetchedAt: 1, elements: [knownNo, unknown] }, station)
  assert.equal(d.pistes[0].snow, null)
  const allNo = await analyzeLib.analyze({ fetchedAt: 1, elements: [knownNo, { ...unknown, id: 913, tags: { ...unknown.tags, 'piste:snowmaking': 'false' } }] }, station)
  assert.equal(allNo.pistes[0].snow, false)
})

test('analyse : les statuts inconnus restent inconnus', async () => {
  const d = await analyzeLib.analyze({ fetchedAt: 1, elements: [way(10, { aerialway: 'gondola', name: 'Sans statut' }, baseCoords)] }, station)
  assert.equal(d.lifts[0].status, 'unknown')
})

test('analyse : les tags de relation sont hérités par les ways membres', async () => {
  const member = way(20, {}, baseCoords)
  const relation = { type: 'relation', id: 21, tags: { type: 'route', 'piste:type': 'downhill', 'piste:difficulty': 'easy', name: 'Piste relation' }, members: [{ type: 'way', ref: 20, role: '' }] }
  const d = await analyzeLib.analyze({ fetchedAt: 1, elements: [relation, member] }, station)
  assert.equal(d.pistes.length, 1)
  assert.equal(d.pistes[0].name, 'Piste relation')
})


test('analyse : un profil avec altitude manquante aux extrémités reste indisponible', async () => {
  const partialAnalyze = loadTs('src/lib/analyze.ts', {
    '@turf/turf': turf,
    './dem': { loadElevation: async () => (p) => p[0] < 1.805 ? NaN : 2200 + (p[1] - 42.7) * 10000 },
  })
  const d = await partialAnalyze.analyze({ fetchedAt: 1, elements: [way(93, { 'piste:type': 'downhill', name: 'Altitude partielle', 'piste:difficulty': 'easy' }, baseCoords)] }, station)
  assert.equal(d.pistes[0].profile, null)
})

test('analyse : les URL non HTTP(S) ne sont pas exposées comme liens', async () => {
  const d = await analyzeLib.analyze({ fetchedAt: 1, elements: [
    { type: 'node', id: 30, lon: 1.8, lat: 42.7, tags: { amenity: 'restaurant', name: 'Danger', website: 'javascript:alert(1)' } },
  ] }, station)
  assert.equal(d.pois[0].website, undefined)
})



test('analyse : les POI en construction ne sont pas présentés comme des services disponibles', async () => {
  const d = await analyzeLib.analyze({ fetchedAt: 1, elements: [
    { type: 'node', id: 101, lon: 1.8, lat: 42.7, tags: { amenity: 'restaurant', name: 'Restaurant en travaux', construction: 'yes' } },
    { type: 'node', id: 102, lon: 1.801, lat: 42.7, tags: { amenity: 'toilets', name: 'Toilettes' } },
  ] }, station)
  assert.deepEqual(d.pois.map((p) => p.name), ['Toilettes'])
})

test('analyse : les statuts de tronçons sont agrégés de façon prudente', async () => {
  const open = way(70, { 'piste:type': 'downhill', name: 'Piste mixte', 'piste:difficulty': 'easy', 'piste:status': 'open' }, baseCoords)
  const unknown = way(71, { 'piste:type': 'downhill', name: 'Piste mixte', 'piste:difficulty': 'easy' }, [[1.81, 42.7], [1.815, 42.69]])
  const closed = way(72, { 'piste:type': 'downhill', name: 'Piste fermée', 'piste:difficulty': 'easy', 'piste:status': 'closed' }, baseCoords)
  const open2 = way(73, { 'piste:type': 'downhill', name: 'Piste fermée', 'piste:difficulty': 'easy', 'piste:status': 'open' }, [[1.81, 42.7], [1.815, 42.69]])
  const d = await analyzeLib.analyze({ fetchedAt: 1, elements: [open, unknown, closed, open2] }, station)
  assert.equal(d.pistes.find((p) => p.name === 'Piste mixte').status, 'unknown')
  assert.equal(d.pistes.find((p) => p.name === 'Piste fermée').status, 'closed')
})

test('analyse : les POI relationnels sont localisés et les domaines web nus sont normalisés', async () => {
  const relation = { type: 'relation', id: 80, tags: { type: 'multipolygon', amenity: 'restaurant', name: 'Auberge de test', website: 'www.example.org' }, members: [{ type: 'way', ref: 81, role: 'outer', geometry: [{ lon: 1.8, lat: 42.7 }, { lon: 1.801, lat: 42.7 }, { lon: 1.801, lat: 42.701 }] }] }
  const d = await analyzeLib.analyze({ fetchedAt: 1, elements: [relation] }, station)
  assert.equal(d.pois.length, 1)
  assert.deepEqual(d.pois[0].coords, [1.8006666666666666, 42.700333333333336])
  assert.equal(d.pois[0].website, 'https://www.example.org/')
})



test('audit de correspondance : une remontée fermée ne gonfle pas le risque de bouchon', () => {
  const piste = { id: 'p1', profile: { length: 1000, maxSlope: 20 }, segments: [[[1.8, 42.71], [1.801, 42.7]]], status: 'open' }
  const lift = { id: 'l1', coords: [[1.8, 42.7], [1.8, 42.71]], profile: { length: 1000 }, capacity: 3000, status: 'closed' }
  const d = { lifts: [lift], pistes: [piste] }
  assert.deepEqual(analyzeLib.bottlenecks(d), [])
  assert.deepEqual(analyzeLib.servingLifts(d, piste), [])
})

test('audit : les remontées au statut inconnu ne sont pas comptées comme ouvertes dans les bouchons', () => {
  const lift = { id: 'l-unknown', coords: [[1.8, 42.7], [1.8, 42.71]], profile: { length: 1000 }, capacity: 3000, status: 'unknown' }
  const piste = { id: 'p-unknown', profile: { length: 1000, maxSlope: 20 }, segments: [[[1.8, 42.71], [1.801, 42.7]]], status: 'unknown' }
  assert.deepEqual(analyzeLib.bottlenecks({ lifts: [lift], pistes: [piste] }), [])
  assert.deepEqual(analyzeLib.servingLifts({ lifts: [lift], pistes: [piste] }, piste), [])
})

test('collecte OSM : bascule sur le serveur suivant et conserve le vrai message HTTP', async () => {
  const originalFetch = global.fetch
  let calls = 0
  global.fetch = async () => {
    calls++
    if (calls === 1) return { ok: false, status: 429 }
    return { ok: true, json: async () => ({ elements: [{ type: 'node', id: 1 }] }) }
  }
  try {
    const result = await overpassLib.scan([42.64, 1.74, 42.735, 1.86])
    assert.equal(calls, 2)
    assert.equal(result.elements.length, 1)
    assert.ok(result.fetchedAt > 0)
  } finally { global.fetch = originalFetch }
})

test('collecte OSM : le message final expose le dernier code HTTP', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => ({ ok: false, status: 503 })
  try { await assert.rejects(() => overpassLib.scan([42.64, 1.74, 42.735, 1.86], { delays: [0] }), /HTTP 503/) }
  finally { global.fetch = originalFetch }
})

test('collecte OSM : un 504 est réessayé automatiquement', async () => {
  const originalFetch = global.fetch
  let calls = 0
  const retries = []
  global.fetch = async () => (++calls <= 3 ? { ok: false, status: 504 } : { ok: true, json: async () => ({ elements: [] }) })
  try {
    await overpassLib.scan([42.64, 1.74, 42.735, 1.86], { delays: [0, 1], onRetry: (n) => retries.push(n) })
    assert.equal(calls, 4)
    assert.deepEqual(retries, [2])
  } finally { global.fetch = originalFetch }
})

test('requête Overpass : bbox interpolée, relations et géométries membres demandées', () => {
  const q = overpassLib.query([42.64, 1.74, 42.735, 1.86])
  assert.match(q, /42\.64,1\.74,42\.735,1\.86/)
  assert.match(q, /relation\["amenity"/)
  assert.match(q, /\._;>;\)/)
  assert.match(q, /out body geom/)
})

test('itinéraire local : réseau piéton bidirectionnel et connectivité', () => {
  const road = way(40, { highway: 'footway', oneway: 'yes' }, [[1.8, 42.7], [1.8005, 42.7], [1.801, 42.7]])
  const data = { elements: [road] }
  const forward = navLib.localPedestrianRoute(data, [1.8, 42.7], [1.801, 42.7])
  const reverse = navLib.localPedestrianRoute(data, [1.801, 42.7], [1.8, 42.7])
  assert.ok(forward && reverse)
  assert.equal(forward.source, 'local-osm')
  assert.ok(forward.distanceKm > 0)
})

test('itinéraire local : respecte les restrictions piétonnes et les sens uniques piétons', () => {
  const privateRoad = way(50, { highway: 'footway', access: 'private' }, [[1.8, 42.7], [1.801, 42.7]])
  const abandonedRoad = way(51, { highway: 'footway', abandoned: 'yes' }, [[1.8, 42.7], [1.801, 42.7]])
  assert.equal(navLib.localPedestrianRoute({ elements: [privateRoad] }, [1.8, 42.7], [1.801, 42.7]), null)
  assert.equal(navLib.localPedestrianRoute({ elements: [abandonedRoad] }, [1.8, 42.7], [1.801, 42.7]), null)
  const oneWay = way(52, { highway: 'footway', 'oneway:foot': 'yes' }, [[1.8, 42.7], [1.801, 42.7]])
  assert.ok(navLib.localPedestrianRoute({ elements: [oneWay] }, [1.8, 42.7], [1.801, 42.7]))
  assert.equal(navLib.localPedestrianRoute({ elements: [oneWay] }, [1.801, 42.7], [1.8, 42.7]), null)
})


test('itinéraire local : accroche la position au milieu des longs segments, pas seulement aux nœuds', () => {
  const longWay = way(55, { highway: 'footway', 'oneway:foot': 'yes' }, [[1.8, 42.7], [1.806, 42.7]])
  const forward = navLib.localPedestrianRoute({ elements: [longWay] }, [1.802, 42.70002], [1.804, 42.70002])
  const reverse = navLib.localPedestrianRoute({ elements: [longWay] }, [1.804, 42.70002], [1.802, 42.70002])
  assert.ok(forward)
  assert.equal(reverse, null)
  assert.ok(forward.distanceKm < 0.3)
})

test('itinéraire local : refuse un point trop éloigné du réseau', () => {
  const road = way(60, { highway: 'footway' }, [[1.8, 42.7], [1.801, 42.7]])
  assert.equal(navLib.localPedestrianRoute({ elements: [road] }, [1.8, 42.7], [1.81, 42.7]), null)
})



test('itinéraire remontée : destination limitée aux deux gares terminales', () => {
  const coords = [[1.8, 42.7], [1.805, 42.705], [1.81, 42.71]]
  assert.deepEqual(navLib.nearestLiftTerminal(coords, [1.804, 42.704]), coords[0])
  assert.deepEqual(navLib.nearestLiftTerminal(coords, [1.809, 42.709]), coords[2])
  assert.equal(navLib.nearestLiftTerminal([[1.8, 42.7]], [1.8, 42.7]), null)
  assert.equal(navLib.nearestLiftTerminal(coords, [500, 42.7]), null)
})

test('géolocalisation : accepte une position valide et refuse des coordonnées invalides', async () => {
  const originalNavigator = global.navigator
  Object.defineProperty(global, 'navigator', { configurable: true, value: { geolocation: { getCurrentPosition: (success) => success({ coords: { longitude: 1.8, latitude: 42.7, accuracy: 25 } }) } } })
  try { assert.deepEqual(await navLib.locateUser(), [1.8, 42.7]) }
  finally { Object.defineProperty(global, 'navigator', { configurable: true, value: originalNavigator }) }
  Object.defineProperty(global, 'navigator', { configurable: true, value: { geolocation: { getCurrentPosition: (success) => success({ coords: { longitude: 500, latitude: 42.7 } }) } } })
  try { await assert.rejects(() => navLib.locateUser(), /position invalide/) }
  finally { Object.defineProperty(global, 'navigator', { configurable: true, value: originalNavigator }) }
  Object.defineProperty(global, 'navigator', { configurable: true, value: { geolocation: { getCurrentPosition: (success) => success({ coords: { longitude: 1.8, latitude: 42.7, accuracy: 450 } }) } } })
  try { await assert.rejects(() => navLib.locateUser(), /trop imprécise/) }
  finally { Object.defineProperty(global, 'navigator', { configurable: true, value: originalNavigator }) }
  for (const accuracy of [NaN, Infinity, 0, -1]) {
    Object.defineProperty(global, 'navigator', { configurable: true, value: { geolocation: { getCurrentPosition: (success) => success({ coords: { longitude: 1.8, latitude: 42.7, accuracy } }) } } })
    try { await assert.rejects(() => navLib.locateUser(), /précision exploitable/) }
    finally { Object.defineProperty(global, 'navigator', { configurable: true, value: originalNavigator }) }
  }
})

test('itinéraire Valhalla : décode une géométrie polyline6 et valide les durées', async () => {
  const encode = (points) => {
    let lastLat = 0, lastLon = 0, out = ''
    const part = (n) => {
      let v = n < 0 ? ~(n << 1) : n << 1
      while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5 }
      out += String.fromCharCode(v + 63)
    }
    for (const [lon, lat] of points) {
      const ilat = Math.round(lat * 1e6), ilon = Math.round(lon * 1e6)
      part(ilat - lastLat); part(ilon - lastLon); lastLat = ilat; lastLon = ilon
    }
    return out
  }
  const originalFetch = global.fetch
  const shape = encode([[1.8, 42.7], [1.801, 42.701]])
  global.fetch = async () => ({ ok: true, json: async () => ({ trip: { summary: { length: 1.2, time: 300 }, legs: [{ shape, maneuvers: [{ instruction: 'Continuer' }] }] } }) })
  try {
    const route = await navLib.pedestrianRoute([1.8, 42.7], [1.801, 42.701])
    assert.equal(route.source, 'valhalla')
    assert.equal(route.distanceKm, 1.2)
    assert.equal(route.durationMin, 5)
    assert.equal(route.coordinates.length, 2)
    assert.deepEqual(route.instructions, ['Continuer'])
  } finally { global.fetch = originalFetch }
})

test('itinéraire Valhalla : refuse une géométrie tronquée', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => ({ ok: true, json: async () => ({ trip: { summary: { length: 1, time: 60 }, legs: [{ shape: '!' }] } }) })
  try { await assert.rejects(() => navLib.pedestrianRoute([1.8, 42.7], [1.801, 42.701]), /Géométrie d’itinéraire invalide/) }
  finally { global.fetch = originalFetch }
})

test('météo : les champs manquants ne sont pas présentés comme une donnée valide', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => ({ ok: true, json: async () => ({ current: { temperature_2m: 2 } }) })
  try { await assert.rejects(() => liveLib.fetchLiveWeather('ax', [1.8, 42.7], 1900), /incomplète/) }
  finally { global.fetch = originalFetch }
})


test('météo : une réponse complète produit des valeurs et une date', async () => {
  const originalFetch = global.fetch
  global.fetch = async () => ({ ok: true, json: async () => ({ current: { temperature_2m: -3, apparent_temperature: -7, wind_speed_10m: 22, wind_gusts_10m: 45, snowfall: 1.2, precipitation: 0.4, weather_code: 71, time: '2026-12-25T12:00' } }) })
  try {
    const weather = await liveLib.fetchLiveWeather('ax', [1.812, 42.69], 1900)
    assert.equal(weather.temperature, -3)
    assert.equal(weather.snowfall, 1.2)
    assert.equal(weather.code, 71)
    assert.ok(weather.fetchedAt > 0)
  } finally { global.fetch = originalFetch }
})


test('météo : un cache incomplet ou corrompu ne devient pas une météo affichable', async () => {
  const cachedLive = loadTs('src/lib/live.ts', { './overpass': { saveMeta: async () => {}, readMeta: async () => ({ temperature: -2 }) } })
  const originalFetch = global.fetch
  global.fetch = async () => { throw new Error('offline') }
  try { await assert.rejects(() => cachedLive.fetchLiveWeather('ax', [1.8, 42.7], 1900), /offline/) }
  finally { global.fetch = originalFetch }
})

test('météo : libellés de conditions connus', () => {
  assert.equal(liveLib.weatherLabel(0), 'Ciel dégagé')
  assert.equal(liveLib.weatherLabel(71), 'Neige')
  assert.equal(liveLib.weatherLabel(95), 'Orage')
})

test('relief : conversion longitude/latitude vers tuile stable', () => {
  const xy = demLib.tileXY(1.812, 42.69, 13)
  assert.equal(xy.length, 2)
  assert.ok(xy.every(Number.isFinite))
  assert.ok(xy[0] > 0 && xy[1] > 0)
})

test('statistiques altitude : absence de relief affichée comme inconnue, couverture mesurée explicite', () => {
  const noRelief = analyzeLib.stats({ pistes: [{ lengthM: 1000, snow: null, below1600: 0, segSamples: [] }], lifts: [] })
  assert.equal(noRelief.lowPct, null)
  assert.equal(noRelief.elevationKm, 0)
  const partial = analyzeLib.stats({ pistes: [{ lengthM: 2000, snow: true, below1600: 500, segSamples: [[{ d: 0 }, { d: 1000 }]] }], lifts: [] })
  assert.equal(partial.elevationKm, 1)
  assert.equal(partial.lowPct, 50)
})

test('hors ligne : paquet limité aux données essentielles, sans téléchargement massif de tuiles', () => {
  const mapSource = fs.readFileSync(path.join(__dirname, '../src/components/MapView.tsx'), 'utf8')
  const appSource = fs.readFileSync(path.join(__dirname, '../src/App.tsx'), 'utf8')
  const viteSource = fs.readFileSync(path.join(__dirname, '../vite.config.ts'), 'utf8')
  assert.match(mapSource, /satellite: raster\(ORTHO_URL, 15, 10\)/)
  assert.match(mapSource, /plan: raster\(PLAN_URL, 16\)/)
  assert.match(mapSource, /tiles\.openfreemap\.org\/planet/)
  assert.match(mapSource, /outdoor-forest/)
  assert.match(mapSource, /outdoor-waterway/)
  assert.match(mapSource, /outdoor-building/)
  assert.match(mapSource, /outdoor-roads/)
  assert.match(mapSource, /maxzoom: 14/)
  assert.match(appSource, /writeCache\(cacheKey, targetData, controller\.signal\)/)
  assert.match(appSource, /offline-v3/)
  assert.match(appSource, /readVerifiedOfflineData\(station\.id\)/)
  assert.match(appSource, /SHA-256/)
  assert.match(appSource, /verifiedManifest\.sha256/)
  assert.match(appSource, /shellResourceCount/)
  assert.match(appSource, /dataBytes/)
  assert.match(appSource, /navigator\.storage\?\.persist/)
  assert.match(appSource, /readMeta<OfflineManifest>/)
  assert.match(appSource, /verifiedManifest\.elementCount/)
  assert.match(appSource, /shellUrls/)
  assert.match(appSource, /inspectCache\(shellCache\)/)
  assert.match(appSource, /shellSha256/)
  assert.match(appSource, /currentInventory\?\.sha256/)
  assert.match(appSource, /tuiles non consultées/)
  assert.doesNotMatch(appSource, /\bconfirm\(|\balert\(|type="file"/)
  assert.doesNotMatch(appSource, /for \(let z = from; z <= to; z\+\+\)/)
  assert.doesNotMatch(appSource, /tileCache\.put/)
  assert.match(viteSource, /cacheName: 'tuiles'/)
})

test('actualisation au retour dans l’application écoute le document, pas window', () => {
  const appSource = fs.readFileSync(path.join(__dirname, '../src/App.tsx'), 'utf8')
  assert.match(appSource, /document\.addEventListener\('visibilitychange'/)
  assert.doesNotMatch(appSource, /window\.addEventListener\('visibilitychange'/)
})


test('géorepérage : refuse une position GPS située loin hors de la zone Ax', () => {
  const bounds = [42.64, 1.74, 42.735, 1.86]
  assert.equal(geoLib.isInsideBounds([1.812, 42.69], bounds), true)
  assert.equal(geoLib.isInsideBounds([2.5, 43.0], bounds), false)
  assert.equal(geoLib.isInsideBounds([1.812, 42.69], [42.7, 1.8, 42.6, 1.9]), false)
})

test('géorepérage : tolérance GPS métrique et refus des coordonnées invalides', () => {
  const bounds = [42.64, 1.74, 42.735, 1.86]
  assert.equal(geoLib.isInsideBounds([1.739, 42.69], bounds), false)
  assert.equal(geoLib.isInsideBounds([1.739, 42.69], bounds, 100), true)
  assert.equal(geoLib.isInsideBounds([NaN, 42.69], bounds, 100), false)
})

test('géorepérage : un trajet ne peut pas sortir de l’enveloppe de sécurité', () => {
  const bounds = [42.64, 1.74, 42.735, 1.86]
  assert.equal(geoLib.routeWithinBounds([[1.80, 42.69], [1.82, 42.70]], bounds), true)
  assert.equal(geoLib.routeWithinBounds([[1.80, 42.69], [2.4, 43.0]], bounds), false)
  assert.equal(geoLib.routeWithinBounds([[1.80, 42.69]], bounds), false)
})

test('géorepérage polygonal : exclut les zones hors du domaine même dans la bbox', () => {
  const area = [[1.8, 42.7], [1.82, 42.7], [1.82, 42.72], [1.8, 42.72], [1.8, 42.7]]
  assert.equal(geoLib.isValidPolygon(area), true)
  assert.equal(geoLib.isInsidePolygon([1.81, 42.71], area), true)
  assert.equal(geoLib.isInsidePolygon([1.825, 42.71], area), false)
  assert.equal(geoLib.routeWithinArea([[1.805, 42.705], [1.815, 42.715]], area), true)
  assert.equal(geoLib.routeWithinArea([[1.805, 42.705], [1.825, 42.715]], area), false)
  const concave = [[0, 0], [4, 0], [4, 4], [3, 4], [3, 1], [1, 1], [1, 4], [0, 4], [0, 0]]
  assert.equal(geoLib.routeWithinArea([[0.5, 3], [3.5, 3]], concave), false)
  assert.equal(geoLib.isValidPolygon([[0, 0], [2, 2], [0, 2], [2, 0], [0, 0]]), false)
  assert.equal(geoLib.routeWithinArea([[1.805, 42.705], [1.815, 42.715]], undefined), false)
  assert.equal(geoLib.isValidPolygon([[1.8, 42.7], [1.82, 42.7], [1.82, 42.72]]), false)
})

test('carte : limite le déplacement à la station et réduit les marqueurs aux zooms utiles', () => {
  const mapSource = fs.readFileSync(path.join(__dirname, '../src/components/MapView.tsx'), 'utf8')
  assert.match(mapSource, /maxBounds: cameraBounds\(props\.station, null\)/)
  assert.match(mapSource, /m\.setMaxBounds\(/)
  assert.match(mapSource, /minzoom: 13\.5/)
  assert.match(mapSource, /minzoom: 13\.2/)
  assert.match(mapSource, /clusterRadius: 44/)
  assert.match(mapSource, /poi-cluster-hit/)
  assert.equal([...mapSource.matchAll(/\{ id: 'areas'/g)].length, 1)
  assert.doesNotMatch(mapSource, /slice\(0, 80\)/)
  assert.match(mapSource, /minzoom: 13\.8/)
  assert.match(mapSource, /vis\('neige', winter\)/)
  assert.match(mapSource, /'raster-opacity', base === 'satellite' \? 0\.28 : 1/)
})

test('navigation : départ, arrivée et géométrie complète sont contrôlés avant affichage', () => {
  const appSource = fs.readFileSync(path.join(__dirname, '../src/App.tsx'), 'utf8')
  assert.match(appSource, /const area = domain\?\.boundary\?\.polygon/)
  assert.match(appSource, /if \(!area\)/)
  assert.match(appSource, /!isInsidePolygon\(userLocation, area\)/)
  assert.match(appSource, /!isInsidePolygon\(origin, area\)/)
  assert.match(appSource, /!isInsidePolygon\(destination, area\)/)
  assert.match(appSource, /!routeWithinArea\(r\.coordinates, area\)/)
})

const boundaryLib = loadTs('src/lib/boundary.ts')
const stationLib = loadTs('src/lib/station.ts')
const stationDir = path.join(__dirname, '../src/stations')
const stationFiles = fs.readdirSync(stationDir).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(fs.readFileSync(path.join(stationDir, f), 'utf8'))])
const axStation = stationLib.parseStation(stationFiles.find(([f]) => f === 'ax.json')[1])
const config = boundaryLib.DEFAULT_BOUNDARY
const core = [[1.8, 42.7], [1.83, 42.72], [1.79, 42.73]]
const offset = ([lon, lat], east, north) => [lon + east / (111320 * Math.cos(lat * rad)), lat + north / 111320]

test('limite : la marge est en mètres, dans toutes les directions', () => {
  const b = boundaryLib.buildBoundary(core, [], config)
  assert.ok(geoLib.isValidPolygon(b.polygon))
  for (const p of core) for (let k = 0; k < 16; k++) {
    const a = (k * Math.PI) / 8
    assert.ok(geoLib.isInsidePolygon(offset(p, Math.cos(a) * (b.marginMeters - 10), Math.sin(a) * (b.marginMeters - 10)), b.polygon))
  }
  // au-delà du point le plus au sud, la zone s'arrête à la marge
  assert.ok(!geoLib.isInsidePolygon(offset(core[0], 0, -(b.marginMeters + 30)), b.polygon))
})

test('limite : marge ajustée à l’étendue et bornée entre 1 000 et 3 000 m', () => {
  assert.equal(boundaryLib.adaptiveMargin(8000, config), 1500)
  assert.equal(boundaryLib.adaptiveMargin(500, config), 1000)
  assert.equal(boundaryLib.adaptiveMargin(100000, config), 3000)
})

test('limite : un service éloigné n’étire pas la station, un service proche est retenu', () => {
  const alone = boundaryLib.buildBoundary(core, [], config)
  const far = boundaryLib.buildBoundary(core, [offset(core[0], 0, -9000)], config)
  assert.deepEqual(far.polygon, alone.polygon)
  const near = boundaryLib.buildBoundary(core, [offset(core[0], 0, -400)], config)
  assert.ok(near.bounds[0] < alone.bounds[0])
})

test('limite : sans piste ni remontée, aucune limite (navigation fermée)', () => {
  assert.equal(boundaryLib.buildBoundary([], [[1.8, 42.7]], config), null)
})

test('limite : Ax est configurée, l’analyse écarte la station voisine et les services hors zone', async () => {
  const ax = axStation
  assert.equal(ax.boundary.marginMeters, 1500)
  const data = { fetchedAt: 1, elements: [
    way(1, { aerialway: 'chair_lift', name: 'Local' }, baseCoords),
    way(2, { aerialway: 'chair_lift', name: 'Voisine' }, [[1.99, 42.7], [1.995, 42.71]]),
    { type: 'node', id: 3, lon: 1.81, lat: 42.705, tags: { amenity: 'toilets', name: 'Proches' } },
    { type: 'node', id: 4, lon: 1.95, lat: 42.705, tags: { amenity: 'toilets', name: 'Lointaines' } },
  ] }
  const d = await analyzeLib.analyze(data, ax)
  assert.ok(d.boundary)
  assert.deepEqual(d.lifts.map((l) => l.name), ['Local'])
  assert.deepEqual(d.pois.map((p) => p.name), ['Proches'])
})

test('limite : le paquet hors ligne découpé redonne la même limite', async () => {
  const ax = axStation
  const data = { fetchedAt: 9, elements: [
    way(1, { aerialway: 'chair_lift', name: 'Local' }, baseCoords),
    way(2, { highway: 'path' }, [[1.99, 42.7], [1.995, 42.71]]),
    { type: 'node', id: 3, lon: 1.806, lat: 42.705, tags: { amenity: 'toilets' } },
  ] }
  const full = await analyzeLib.analyze(data, ax)
  const clipped = overpassLib.clipToBoundary(data, full.boundary.polygon)
  assert.deepEqual(clipped.elements.map((e) => e.id), [1, 3])
  assert.equal(clipped.fetchedAt, 9)
  assert.deepEqual((await analyzeLib.analyze(clipped, ax)).boundary.polygon, full.boundary.polygon)
})

test('itinéraire local : aucune liaison inventée entre la position et le chemin', () => {
  const road = way(61, { highway: 'footway' }, [[1.8, 42.7], [1.801, 42.7]])
  const r = navLib.localPedestrianRoute({ elements: [road] }, [1.8002, 42.7009], [1.801, 42.7])
  assert.ok(r.coordinates.every((p) => Math.abs(p[1] - 42.7) < 1e-9))
  assert.match(r.instructions[0], /liaison non tracée/)
})

const skiLib = loadTs('src/lib/skiroute.ts', { './analyze': analyzeLib })
const offlineLib = loadTs('src/lib/offline.ts')

test('stations : chaque fichier est valide, avec un identifiant égal à son nom', () => {
  assert.ok(stationFiles.length >= 4)
  for (const [file, raw] of stationFiles) assert.equal(`${stationLib.parseStation(raw).id}.json`, file)
  assert.throws(() => stationLib.parseStation({ id: 'x', name: 'X', bbox: [2, 2, 1, 1] }), /bbox/)
})

// une remontée A→B, puis deux pistes pour redescendre
const A = [1.8, 42.70], B = [1.8, 42.71]
const lift = (type, extra = {}) => ({ id: 'l1', name: 'Test', type, typeLabel: type === 'gondola' ? 'Télécabine' : 'Télésiège', status: 'open', coords: [A, B], lengthM: 1100, osm: [1], ...extra })
const piste = (id, name, difficulty, coords, extra = {}) => ({ id, name, difficulty, status: 'open', segments: [coords], osm: [Number(id.slice(1))], ...extra })
const red = piste('p2', 'Directe', 'rouge', [B, A])
const blue = piste('p3', 'Détour', 'bleue', [B, [1.806, 42.705], A])
const graphOf = (lifts, pistes, elements = []) => skiLib.buildSkiGraph({ lifts, pistes }, { elements, fetchedAt: 1 })

test('ski : monte par la remontée et descend selon le niveau maximal', () => {
  const g = graphOf([lift('chair_lift')], [red, blue])
  const hard = skiLib.skiRoute(g, B, [A], 'rouge')
  assert.match(hard.steps.map((s) => s.instruction).join(' '), /Directe/)
  const easy = skiLib.skiRoute(g, B, [A], 'bleue')
  assert.match(easy.steps.map((s) => s.instruction).join(' '), /Détour/)
  assert.equal(skiLib.skiRoute(g, B, [A], 'verte'), null)
  const up = skiLib.skiRoute(g, A, [B], 'bleue')
  assert.deepEqual(up.steps.map((s) => s.mode), ['lift'])
  assert.match(up.steps[0].instruction, /gardez les skis/)
})

test('ski : une piste ne se remonte pas, une piste fermée ou hors-piste est écartée', () => {
  assert.equal(skiLib.skiRoute(graphOf([], [red]), A, [B], 'noire'), null)
  assert.equal(skiLib.skiRoute(graphOf([], [{ ...red, status: 'closed' }]), B, [A], 'noire'), null)
  assert.equal(skiLib.skiRoute(graphOf([], [red], [way(2, { 'piste:type': 'downhill', 'piste:difficulty': 'freeride' }, [B, A])]), B, [A], 'noire'), null)
})

test('ski : télécabine déchaussée, puis consigne de rechausser', () => {
  const g = graphOf([lift('gondola')], [piste('p4', 'Retour', 'bleue', [B, [1.801, 42.705], A])])
  const r = skiLib.skiRoute(g, A, [[1.801, 42.705]], 'bleue')
  assert.match(r.steps[0].instruction, /Déchaussez/)
  assert.match(r.steps[1].instruction, /Rechaussez/)
})

test('ski : un chemin à pied demande de déchausser, et le trace à part', () => {
  const C = [1.803, 42.70]
  const g = graphOf([], [red], [way(9, { highway: 'footway', name: 'Sentier' }, [A, C])])
  const r = skiLib.skiRoute(g, B, [C], 'rouge')
  assert.deepEqual(r.steps.map((s) => s.mode), ['ski', 'walk'])
  assert.match(r.steps[1].instruction, /Déchaussez les skis/)
})

test('ski : statut inconnu signalé', () => {
  const r = skiLib.skiRoute(graphOf([], [{ ...red, status: 'unknown' }]), B, [A], 'rouge')
  assert.match(r.warnings[0], /non confirmée/)
})

test('hors ligne : seul l’essentiel est conservé et la limite reste identique', async () => {
  const data = { fetchedAt: 5, elements: [
    way(1, { aerialway: 'chair_lift', name: 'Local', start_date: '1980', 'aerialway:capacity': '900' }, baseCoords),
    { type: 'node', id: 2, lon: 1.806, lat: 42.705, tags: { amenity: 'toilets', operator: 'Mairie' } },
    { type: 'node', id: 3, lon: 1.806, lat: 42.704, tags: { amenity: 'post_box' } },
  ] }
  const full = await analyzeLib.analyze(data, axStation)
  const light = offlineLib.essentialData(data, full.boundary.polygon)
  assert.deepEqual(light.elements.map((e) => e.id), [1, 2])
  assert.deepEqual(light.elements[0].tags, { aerialway: 'chair_lift', name: 'Local' })
  assert.deepEqual((await analyzeLib.analyze(light, axStation)).boundary.polygon, full.boundary.polygon)
})

test('bug : le départ ne saute pas vers un tracé plus éloigné', () => {
  const near = piste('p20', 'Proche', 'bleue', [[1.8, 42.71], [1.8, 42.70]])
  const far = piste('p21', 'Loin', 'bleue', [[1.8014, 42.701], [1.8014, 42.69]])
  assert.equal(skiLib.skiRoute(graphOf([], [near, far]), [1.8, 42.701], [[1.8014, 42.69]], 'bleue'), null)
})

test('bug : liaison fermée, privée ou trop difficile non empruntée', () => {
  for (const extra of [{ access: 'no' }, { 'piste:status': 'closed' }, { 'piste:abandoned': 'yes' }, { 'piste:difficulty': 'advanced' }]) {
    const g = graphOf([], [], [way(30, { 'piste:type': 'connection', ...extra }, [A, B])])
    assert.equal(skiLib.skiRoute(g, A, [B], 'bleue'), null, JSON.stringify(extra))
  }
})

test('bug : viser une piste mène à son départ, pas au milieu', () => {
  const two = { ...red, segments: [[B, [1.8, 42.705]], [[1.8, 42.705], A]] }
  assert.deepEqual(skiLib.pisteEntries(two), [B])
})

const clusterLib = loadTs('src/lib/cluster.ts')
const shareLib = loadTs('src/lib/share.ts')

test('stations voisines : seul le domaine proche du centre est gardé', () => {
  const center = [0.448, 42.792]
  const at = (e, n) => offset(center, e, n)
  const shapes = [[at(0, 0), at(0, 800)], [at(100, 800), at(900, 900)], [at(4000, 0), at(4000, 1500)]]
  assert.deepEqual(clusterLib.mainCluster(shapes, center), [true, true, false])
})

test('liens partagés : aller-retour et valeurs invalides ignorées', () => {
  const url = shareLib.buildLink('https://x.test/?old=1', { station: 'ax', from: { point: [1.81, 42.7], name: 'Ma position' }, to: { point: [1.82, 42.71], name: 'Bar, le Refuge' } })
  const link = shareLib.parseLink(new URL(url).search)
  assert.equal(link.station, 'ax')
  assert.deepEqual(link.to, { point: [1.82, 42.71], name: 'Bar, le Refuge' })
  assert.equal(shareLib.parseLink('?p=abc&s=../x').pin, undefined)
  assert.equal(shareLib.parseLink('?s=../x').station, undefined)
})

test('stations : la liste des Pyrénées est complète, sans mention de club', () => {
  assert.ok(stationFiles.length >= 41)
  for (const [f, s] of stationFiles) {
    assert.equal(f, `${s.id}.json`)
    assert.ok(['FR', 'AD', 'ES'].includes(s.country), f)
    assert.ok(stationLib.parseStation(s), f)
    assert.equal(s.outing, undefined)
  }
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../src/App.tsx'), 'utf8'), /Escalquens/i)
})

test('pistes larges : la surface et le court tronçon sans nom rejoignent la piste nommée', () => {
  const o = [1.8, 42.7]
  const p = (e, n) => offset(o, e, n)
  const common = { difficulty: 'bleue', profile: null, lengthM: 0, snow: false }
  const base = () => ({ ...common, areas: [], osm: [] })
  const named = { ...base(), id: 'a', name: 'Sapins', named: true, segments: [[p(0, 0), p(0, 600)]], segSamples: [[]] }
  const area = { ...base(), id: 'b', name: 'Tronçon sans nom', named: false, segments: [], segSamples: [], areas: [[p(-30, 100), p(30, 100), p(30, 500), p(-30, 500), p(-30, 100)]], osm: [2] }
  const stub = { ...base(), id: 'c', name: 'Tronçon sans nom', named: false, segments: [[p(0, 600), p(0, 700)]], segSamples: [[]], osm: [3] }
  const far = { ...base(), id: 'd', name: 'Tronçon sans nom', named: false, segments: [[p(900, 0), p(900, 500)]], segSamples: [[]], osm: [4] }
  const pistes = [named, area, stub, far]
  analyzeLib.mergeUnnamed(pistes, () => 1500)
  assert.deepEqual(pistes.map((x) => x.id), ['a', 'd'])
  assert.equal(named.areas.length, 1)
  assert.equal(named.segments.length, 2)
})

test('stations voisines : une petite station n’est pas avalée par le gros domaine d’à côté', () => {
  const center = [0.39, 42.79]
  const at = (e, n) => offset(center, e, n)
  const shapes = [[at(0, 0), at(0, 900)], [at(2000, 0), at(7000, 0)], [at(2000, 100), at(7000, 3000)]]
  assert.deepEqual(clusterLib.mainCluster(shapes, center), [true, false, false])
})

test('contrôle : la station est rapprochée du bon domaine de référence', async () => {
  const { matchReference, summarize } = await import('../scripts/reference.mjs')
  const feature = (name, lon, lat, status = 'operating') => ({ properties: { name, status, activities: ['downhill'], statistics: { runs: { byActivity: { downhill: { byDifficulty: { easy: { count: 2, lengthInKm: 4 }, expert: { count: 1, lengthInKm: 1.5 } } } } }, lifts: { byType: { chair_lift: { count: 3 } } } } }, geometry: { type: 'Point', coordinates: [lon, lat] } })
  const areas = summarize([feature('Peyragudes', 0.445, 42.79), feature('Val Louron', 0.385, 42.79), feature('Zermatt', 7.7, 46)])
  assert.equal(areas.length, 2)
  const found = matchReference({ id: 'val-louron', name: 'Val Louron', center: [0.406, 42.797] }, areas)
  assert.equal(found.name, 'Val Louron')
  assert.equal(found.downhillKm, 5.5)
  assert.equal(found.lifts, 3)
  assert.equal(matchReference({ id: 'guzet', name: 'Guzet', center: [1.3, 42.79] }, areas), null)
})

test('pistes larges : une surface en plusieurs morceaux donne une surface, pas des tronçons', async () => {
  const o = [1.806, 42.705]
  const p = (e, n) => offset(o, e, n)
  const part = (ref, pts) => ({ type: 'way', ref, role: 'outer', geometry: pts.map(([lon, lat]) => ({ lon, lat })) })
  const sides = [[p(0, 0), p(80, 0)], [p(80, 0), p(80, 400)], [p(0, 400), p(80, 400)], [p(0, 400), p(0, 0)]]
  const data = { fetchedAt: 1, elements: [
    way(1, { aerialway: 'chair_lift', name: 'Local' }, baseCoords),
    ...sides.map((c, i) => way(10 + i, {}, c)),
    { type: 'relation', id: 9, tags: { type: 'multipolygon', 'piste:type': 'downhill', 'piste:difficulty': 'easy', name: 'Large' }, members: sides.map((c, i) => part(10 + i, c)) },
    { type: 'relation', id: 8, tags: { type: 'site', name: 'Toute la station', site: 'piste' }, members: [{ type: 'way', ref: 10, role: '' }] },
  ] }
  const d = await analyzeLib.analyze(data, axStation)
  assert.equal(d.pistes.length, 1)
  assert.equal(d.pistes[0].name, 'Large')
  assert.equal(d.pistes[0].areas.length, 1)
  assert.equal(d.pistes[0].segments.length, 0)
  assert.equal(d.pistes[0].lengthM, 0)
})

test('pistes larges : l’axe sans nom tracé dans une surface nommée prend son nom', async () => {
  const o = [1.806, 42.705]
  const p = (e, n) => offset(o, e, n)
  const data = { fetchedAt: 1, elements: [
    way(1, { aerialway: 'chair_lift', name: 'Local' }, baseCoords),
    way(2, { 'piste:type': 'downhill', 'piste:difficulty': 'easy', area: 'yes', name: 'Large' }, [p(0, 0), p(80, 0), p(80, 600), p(0, 600), p(0, 0)]),
    way(3, { 'piste:type': 'downhill', 'piste:difficulty': 'easy' }, [p(40, 600), p(40, 10)]),
  ] }
  const d = await analyzeLib.analyze(data, axStation)
  assert.equal(d.pistes.length, 1)
  assert.equal(d.pistes[0].name, 'Large')
  assert.equal(d.pistes[0].segments.length, 1)
  assert.ok(d.pistes[0].lengthM > 500)
})

test('pistes larges : la surface et le tracé d’une même piste n’en font qu’une', async () => {
  const o = [1.806, 42.705]
  const p = (e, n) => offset(o, e, n)
  const data = { fetchedAt: 1, elements: [
    way(1, { aerialway: 'chair_lift', name: 'Local' }, baseCoords),
    way(2, { 'piste:type': 'downhill', area: 'yes', name: 'Large' }, [p(0, 0), p(80, 0), p(80, 600), p(0, 600), p(0, 0)]),
    way(3, { 'piste:type': 'downhill', 'piste:difficulty': 'easy', name: 'Large' }, [p(40, 600), p(40, 10)]),
  ] }
  const d = await analyzeLib.analyze(data, axStation)
  assert.equal(d.pistes.length, 1)
  assert.equal(d.pistes[0].areas.length, 1)
  assert.equal(d.pistes[0].difficulty, 'bleue')
})
