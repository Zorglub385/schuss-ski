import { useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, Box, ChevronDown, Compass, Download, Layers, List, Map as MapIcon, Maximize, Search, X, LocateFixed, Route as RouteIcon, CloudSnow, ExternalLink } from 'lucide-react'
import { MapView, liftColor, AGE_STEPS, DEBIT_STEPS, type Base, type LiftMode, type MapApi, type PisteMode } from './components/MapView'
import { Audit } from './components/Audit'
import { LiftDetail, PisteDetail } from './components/Detail'
import { Balise, Segmented, Sheet, fmt } from './components/ui'
import { analyze, normalize, DIFF_COLOR, SLOPE_STEPS } from './lib/analyze'
import { readCache, scan, writeCache, saveMeta, readMeta, type OsmData } from './lib/overpass'
import { STATIONS } from './lib/stations'
import { essentialData } from './lib/offline'
import { buildSkiGraph, skiRoute, type Level, type SkiRoute } from './lib/skiroute'
import type { Domain, LngLat } from './lib/types'
import { fetchLiveWeather, weatherLabel, type LiveWeather } from './lib/live'
import { locateUser, localPedestrianRoute, nearestLiftTerminal, pedestrianRoute, type RouteResult } from './lib/navigation'
import { isInsidePolygon, routeWithinArea } from './lib/geo'
import { expandBounds } from './lib/boundary'

type View = 'carte' | 'liste' | 'audit'
type OfflineManifest = { version: number; stationId: string; stationName: string; createdAt: number; dataFetchedAt: number; elementCount: number; dataBytes: number; sha256: string; shellResourceCount: number; shellUrls: string[]; shellSha256: string; persistentStorage: boolean }

async function inspectCache(cache: Cache) {
  const requests = await cache.keys()
  const records: string[] = []
  for (const request of requests) {
    const response = await cache.match(request)
    if (!response || !response.ok) throw new Error(`Ressource PWA absente ou invalide : ${request.url}`)
    const body = await response.arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', body)
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
    records.push(`${request.url}\n${response.status}\n${body.byteLength}\n${hash}`)
  }
  records.sort()
  const inventory = records.join('\n')
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(inventory))
  const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return { urls: requests.map((r) => r.url).sort(), count: requests.length, sha256 }
}

async function readVerifiedOfflineData(stationId: string): Promise<OsmData | undefined> {
  try {
    if (!crypto.subtle) return undefined
    const [manifest, saved] = await Promise.all([readMeta<OfflineManifest>(`offline:${stationId}`), readCache(`${stationId}:offline-v3`)])
    if (!manifest || manifest.version !== 3 || manifest.stationId !== stationId || !saved?.elements?.length || saved.elements.length !== manifest.elementCount || saved.fetchedAt !== manifest.dataFetchedAt) return undefined
    const bytes = new TextEncoder().encode(JSON.stringify(saved))
    if (bytes.byteLength !== manifest.dataBytes) return undefined
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
    return hash === manifest.sha256 ? saved : undefined
  } catch { return undefined }
}
export default function App() {
  const [stationId, setStationId] = useState(STATIONS[0].id)
  const station = STATIONS.find((s) => s.id === stationId) ?? STATIONS[0]
  const [domain, setDomain] = useState<Domain | null>(null)
  const [status, setStatus] = useState<{ busy?: string; error?: string }>({ busy: 'Chargement des pistes' })
  const [view, setView] = useState<View>('carte')
  const [selId, setSelId] = useState<string | null>(null)
  const [size, setSize] = useState<'peek' | 'full'>('peek')
  const [base, setBase] = useState<Base>('hiver')
  const [pisteMode, setPisteMode] = useState<PisteMode>('officiel')
  const [liftMode, setLiftMode] = useState<LiftMode>('type')
  const [noSnow, setNoSnow] = useState(false)
  const [is3d, set3d] = useState(true)
  const [panel, setPanel] = useState<'layers' | 'stations' | null>(null)
  const [q, setQ] = useState('')
  const [flying, setFlying] = useState(false)
  const [offline, setOffline] = useState('')
  const [offlineRunning, setOfflineRunning] = useState(false)
  const map = useRef<MapApi>(null)
  const file = useRef<HTMLInputElement>(null)
  const raw = useRef<OsmData | undefined>(undefined)
  const loadedStationId = useRef<string | null>(null)
  const loadToken = useRef(0)
  const routeToken = useRef(0)
  const offlineToken = useRef(0)
  const offlineAbort = useRef<AbortController | null>(null)
  const [syncMessage, setSyncMessage] = useState('')
  const [liveWeather, setLiveWeather] = useState<LiveWeather | null>(null)
  const [userLocation, setUserLocation] = useState<LngLat | null>(null)
  const [routeInfo, setRouteInfo] = useState<RouteResult | null>(null)
  const [skiInfo, setSkiInfo] = useState<SkiRoute | null>(null)
  const [travel, setTravel] = useState<'ski' | 'pied'>('ski')
  const [level, setLevel] = useState<Level>('rouge')
  const [departure, setDeparture] = useState<{ name: string; point: LngLat } | null>(null)
  const [online, setOnline] = useState(navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => { window.removeEventListener('online', update); window.removeEventListener('offline', update) }
  }, [])
  // hors ligne, on s'en tient à l'essentiel : carte, pistes, itinéraires et secours
  useEffect(() => {
    if (online) return
    setLiftMode('type')
    setView((v) => (v === 'audit' ? 'carte' : v))
  }, [online])
  const [navMessage, setNavMessage] = useState('')

  async function load() {
    const token = ++loadToken.current
    let cached: OsmData | undefined
    let hasLocalDomain = false
    try {
      const cacheKey = `${station.id}:v2`
      cached = raw.current ?? await readCache(cacheKey) ?? await readVerifiedOfflineData(station.id) ?? await readCache(station.id)
      if (token !== loadToken.current) return
      if (!cached || !Array.isArray(cached.elements) || !cached.elements.length) {
        cached = undefined
        raw.current = undefined
      } else {
        raw.current = cached
      }
      if (cached && loadedStationId.current !== station.id) {
        const localDomain = await analyze(cached, station)
        if (token !== loadToken.current) return
        if (!localDomain.pistes.length && !localDomain.lifts.length) {
          cached = undefined
          raw.current = undefined
          loadedStationId.current = null
        } else {
          setDomain(localDomain)
          loadedStationId.current = station.id
          hasLocalDomain = true
        }
      }
      if (cached) setStatus({})
      if (!navigator.onLine) {
        if (!cached || !hasLocalDomain && loadedStationId.current !== station.id) throw new Error('Aucune donnée de station exploitable enregistrée. Connectez-vous pour télécharger le domaine.')
        return
      }
      setStatus({ busy: cached ? 'Actualisation des données cartographiques' : 'Scan des pistes, remontées et services' })
      // la collecte couvre la marge maximale, pour disposer des chemins jusqu'au bord de la limite
      const freshData = await scan(expandBounds(station.bbox!, station.boundary?.maxMarginMeters ?? 0))
      if (token !== loadToken.current) return
      const freshDomain = await analyze(freshData, station)
      if (token !== loadToken.current) return
      if (!freshDomain.pistes.length && !freshDomain.lifts.length) throw new Error('Aucune piste ni remontée exploitable dans les données reçues.')
      raw.current = freshData
      setDomain(freshDomain)
      loadedStationId.current = station.id
      setStatus({})
      try {
        await writeCache(`${station.id}:v2`, freshData)
        if (token !== loadToken.current) return
        setSyncMessage('')
      } catch (cacheError) {
        if (token !== loadToken.current) return
        setSyncMessage(`Données actualisées, mais sauvegarde hors ligne impossible : ${(cacheError as Error).message}`)
      }
    } catch (e) {
      if (token !== loadToken.current) return
      if (hasLocalDomain || loadedStationId.current === station.id) {
        setStatus({})
        setSyncMessage(`Actualisation impossible : ${(e as Error).message}. Les dernières données enregistrées restent affichées.`)
      } else {
        setStatus({ error: (e as Error).message })
      }
    }
  }
  useEffect(() => {
    raw.current = undefined
    loadedStationId.current = null
    routeToken.current++
    offlineAbort.current?.abort()
    offlineAbort.current = null
    offlineToken.current++
    setOfflineRunning(false)
    setDomain(null)
    setSelId(null)
    setRouteInfo(null)
    setSkiInfo(null)
    setDeparture(null)
    setUserLocation(null)
    map.current?.setLocation(null)
    map.current?.setRoute(null)
    setOffline('')
    setPanel(null)
    setLiveWeather(null)
    setNavMessage('')
    setSyncMessage('')
    setStatus({ busy: 'Chargement des données de la station' })
    void load()
  }, [station.id])

  useEffect(() => {
    let active = true
    Promise.all([readMeta<OfflineManifest>(`offline:${station.id}`), readCache(`${station.id}:offline-v3`)]).then(async ([manifest, saved]) => {
      if (!active || !manifest || manifest.version !== 3 || manifest.stationId !== station.id || !saved?.elements?.length || saved.elements.length !== manifest.elementCount) return
      const serialized = JSON.stringify(saved)
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(serialized))
      const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
      const cacheNames = await caches.keys()
      const precacheName = cacheNames.find((name) => name.includes('precache'))
      if (!precacheName) return
      const shell = await caches.open(precacheName)
      const inventory = await inspectCache(shell)
      if (!active || hash !== manifest.sha256 || new TextEncoder().encode(serialized).byteLength !== manifest.dataBytes || saved.fetchedAt !== manifest.dataFetchedAt || inventory.sha256 !== manifest.shellSha256 || JSON.stringify(inventory.urls) !== JSON.stringify(manifest.shellUrls)) return
      setOffline(`Paquet hors ligne vérifié (données et ressources PWA, SHA-256) : ${manifest.elementCount.toLocaleString('fr-FR')} objets · enregistré le ${new Date(manifest.createdAt).toLocaleString('fr-FR')}. Les fonds non consultés peuvent nécessiter une connexion.`)
    }).catch(() => undefined)
    return () => { active = false }
  }, [station.id])

  useEffect(() => {
    let active = true
    const altitude = station.weatherAltitude ?? (station.marketing ? (station.marketing.altMin + station.marketing.altMax) / 2 : 1800)
    const refresh = () => fetchLiveWeather(station.id, station.center ?? [0, 0], altitude).then((w) => { if (active) setLiveWeather(w) }).catch(() => undefined)
    refresh()
    const id = window.setInterval(refresh, 10 * 60 * 1000)
    const visible = () => { if (document.visibilityState === 'visible' && navigator.onLine) refresh() }
    document.addEventListener('visibilitychange', visible)
    return () => { active = false; window.clearInterval(id); document.removeEventListener('visibilitychange', visible) }
  }, [station.id])

  useEffect(() => {
    const id = window.setInterval(() => { if (document.visibilityState === 'visible' && navigator.onLine) void load() }, 10 * 60 * 1000)
    const online = () => void load()
    const visible = () => { if (document.visibilityState === 'visible' && navigator.onLine) void load() }
    window.addEventListener('online', online)
    document.addEventListener('visibilitychange', visible)
    return () => { window.clearInterval(id); window.removeEventListener('online', online); document.removeEventListener('visibilitychange', visible) }
  }, [station.id])

  async function importFile(f: File) {
    const token = ++loadToken.current
    const targetStation = station
    try {
      if (f.size > 50 * 1024 * 1024) throw new Error('Fichier trop volumineux (maximum 50 Mo).')
      let json: any
      try { json = JSON.parse(await f.text()) } catch { throw new Error('Le fichier ne contient pas un JSON valide.') }
      if (!json || !Array.isArray(json.elements) || !json.elements.length) throw new Error('Le fichier ne contient aucun élément OSM.')
      const validPoint = (p: any) => p === null || (Number.isFinite(p?.lat) && Number.isFinite(p?.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180)
      const validPointList = (points: any) => points === undefined || (Array.isArray(points) && points.every(validPoint))
      const validCenter = (center: any) => center === undefined || validPoint(center)
      const valid = json.elements.length <= 250000 && json.elements.every((el: any) => el && ['node', 'way', 'relation'].includes(el.type) && Number.isInteger(el.id) && (el.tags === undefined || (el.tags && typeof el.tags === 'object' && !Array.isArray(el.tags) && Object.values(el.tags).every((v) => typeof v === 'string'))) && validPointList(el.geometry) && validCenter(el.center) && (el.nodes === undefined || (Array.isArray(el.nodes) && el.nodes.every(Number.isInteger))) && (el.members === undefined || (Array.isArray(el.members) && el.members.every((m: any) => m && ['node', 'way', 'relation'].includes(m.type) && Number.isInteger(m.ref) && typeof m.role === 'string' && validPointList(m.geometry)))) && (el.type !== 'node' || (Number.isFinite(el.lat) && Number.isFinite(el.lon) && Math.abs(el.lat) <= 90 && Math.abs(el.lon) <= 180)))
      if (!valid) throw new Error('La structure du fichier ne correspond pas à un export Overpass valide (coordonnées ou éléments invalides).')
      const imported: OsmData = { elements: json.elements, fetchedAt: Date.now() }
      const analyzed = await analyze(imported, targetStation)
      if (token !== loadToken.current) return
      if (!analyzed.pistes.length && !analyzed.lifts.length) throw new Error('Aucune piste ni remontée exploitable dans cet export.')
      raw.current = imported
      loadedStationId.current = targetStation.id
      setDomain(analyzed)
      setStatus({})
      try {
        await writeCache(`${targetStation.id}:v2`, imported)
        if (token !== loadToken.current) return
        setSyncMessage('Export OSM importé et enregistré sur cet appareil.')
      } catch (cacheError) {
        if (token !== loadToken.current) return
        setSyncMessage(`Export importé, mais sauvegarde locale impossible : ${(cacheError as Error).message}`)
      }
    } catch (error) {
      if (token === loadToken.current) setStatus({ error: (error as Error).message || 'Import impossible.' })
    } finally {
      if (file.current) file.current.value = ''
    }
  }

  // Prépare un paquet hors ligne limité au domaine et aux données essentielles.
  // Aucun préchargement massif de tuiles tierces : les fonds consultés restent mis en cache normalement.
  async function prepareOffline() {
    const token = ++offlineToken.current
    const controller = new AbortController()
    offlineAbort.current?.abort()
    offlineAbort.current = controller
    const targetStation = station
    const targetData = raw.current && domain?.boundary ? essentialData(raw.current, domain.boundary.polygon) : raw.current
    setOfflineRunning(true)
    try {
      if (!navigator.onLine) throw new Error('Connectez-vous avant de préparer le paquet hors ligne.')
      if (!('serviceWorker' in navigator) || !('caches' in window) || !crypto.subtle) throw new Error('Le stockage hors ligne nécessite HTTPS (ou localhost), une PWA active et Web Crypto.')
      if (!targetData?.elements?.length || !domain) throw new Error('Attendez la fin du chargement des données de la station.')
      setOffline('1/3 · Vérification de l’application installée…')
      const registration = await navigator.serviceWorker.ready
      if (controller.signal.aborted || token !== offlineToken.current) return
      if (!registration.active) throw new Error('Le service hors ligne n’est pas actif. Rechargez l’application puis réessayez.')
      const cacheNames = await caches.keys()
      const precacheName = cacheNames.find((name) => name.includes('precache'))
      if (!precacheName) throw new Error('Les ressources de l’application ne sont pas encore précachées. Rechargez la page après son installation.')
      const shellCache = await caches.open(precacheName)
      const shellInventory = await inspectCache(shellCache)
      const shellEntries = await shellCache.keys()
      const shellUrls = shellInventory.urls
      if (shellEntries.length < 2) throw new Error('Le cache de l’application semble incomplet. Rechargez la page avant de continuer.')
      if (controller.signal.aborted || token !== offlineToken.current) return

      setOffline('2/3 · Enregistrement des pistes, remontées, services et chemins…')
      const serialized = JSON.stringify(targetData)
      const bytes = new TextEncoder().encode(serialized)
      const dataBytes = bytes.byteLength
      const digest = await crypto.subtle.digest('SHA-256', bytes)
      const sha256 = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
      const estimate = await navigator.storage?.estimate?.()
      if (estimate?.quota && estimate.usage !== undefined && estimate.quota - estimate.usage < dataBytes * 1.5) throw new Error('Espace de stockage insuffisant pour enregistrer les données de cette station.')
      if (controller.signal.aborted || token !== offlineToken.current) return
      const cacheKey = `${targetStation.id}:offline-v3`
      await writeCache(cacheKey, targetData, controller.signal)
      if (controller.signal.aborted || token !== offlineToken.current) return
      const saved = await readCache(cacheKey)
      if (!saved?.elements?.length || saved.elements.length !== targetData.elements.length || saved.fetchedAt !== targetData.fetchedAt) throw new Error('La vérification après écriture des données a échoué.')
      const savedBytes = new TextEncoder().encode(JSON.stringify(saved))
      const savedDigest = await crypto.subtle.digest('SHA-256', savedBytes)
      const savedHash = [...new Uint8Array(savedDigest)].map((b) => b.toString(16).padStart(2, '0')).join('')
      if (savedHash !== sha256 || savedBytes.byteLength !== dataBytes) throw new Error('Le contrôle SHA-256 des données enregistrées a échoué.')

      setOffline('3/3 · Vérification du paquet et de son inventaire…')
      const persistentStorage = await navigator.storage?.persist?.() ?? false
      const manifest: OfflineManifest = {
        version: 3, stationId: targetStation.id, stationName: targetStation.name, createdAt: Date.now(),
        dataFetchedAt: saved.fetchedAt, elementCount: saved.elements.length, dataBytes, sha256,
        shellResourceCount: shellEntries.length, shellUrls, shellSha256: shellInventory.sha256, persistentStorage,
      }
      if (controller.signal.aborted || token !== offlineToken.current) return
      await saveMeta(`offline:${targetStation.id}`, manifest)
      if (controller.signal.aborted || token !== offlineToken.current) return
      const [verified, verifiedManifest, currentCacheNames] = await Promise.all([readCache(cacheKey), readMeta<OfflineManifest>(`offline:${targetStation.id}`), caches.keys()])
      const currentPrecache = currentCacheNames.find((name) => name.includes('precache'))
      const currentShell = currentPrecache ? await caches.open(currentPrecache) : null
      const currentInventory = currentShell ? await inspectCache(currentShell) : null
      if (!verified?.elements?.length || !verifiedManifest || verifiedManifest.version !== 3 || verifiedManifest.stationId !== targetStation.id || verifiedManifest.sha256 !== sha256 || verifiedManifest.dataBytes !== dataBytes || verifiedManifest.elementCount !== targetData.elements.length || currentInventory?.sha256 !== shellInventory.sha256 || JSON.stringify(currentInventory?.urls) !== JSON.stringify(shellUrls)) throw new Error('Le paquet ou son inventaire n’a pas résisté à la vérification finale.')
      setOffline(`Paquet prêt et vérifié : ${verified.elements.length.toLocaleString('fr-FR')} objets · ${(dataBytes / 1024 / 1024).toFixed(1)} Mo de données · ${shellEntries.length} ressources PWA${persistentStorage ? ' · stockage persistant accordé' : ' · stockage non garanti contre l’éviction'}. Les tuiles non consultées et les fonds cartographiques ne sont pas inclus.`)
    } catch (e) {
      if (token === offlineToken.current) setOffline(`Préparation hors ligne interrompue : ${(e as Error).message}`)
    } finally {
      if (token === offlineToken.current) { setOfflineRunning(false); offlineAbort.current = null }
    }
  }

  function cancelOffline() {
    offlineAbort.current?.abort()
    offlineAbort.current = null
    offlineToken.current++
    setOfflineRunning(false)
    setOffline('Préparation annulée. Les données déjà enregistrées sont conservées.')
  }

  async function locate() {
    routeToken.current++
    setNavMessage('Recherche de votre position…')
    try {
      const p = await locateUser()
      setUserLocation(p)
      setDeparture(null)
      clearRoute()
      map.current?.setRoute(null)
      setNavMessage(domain?.boundary && !isInsidePolygon(p, domain.boundary.polygon) ? 'Position GPS détectée, hors de la limite de la station : itinéraires indisponibles.' : 'Position GPS détectée.')
      map.current?.setLocation(p)
      map.current?.focus({ id: 'position', name: 'Ma position', category: 'other', categoryLabel: 'Position', coords: p, tags: {}, osm: 0 })
    } catch (e) { setNavMessage((e as Error).message) }
  }

  function clearRoute() {
    setRouteInfo(null)
    setSkiInfo(null)
    map.current?.setRoute(null)
  }

  const origin = departure?.point ?? userLocation
  const graph = useMemo(() => (domain && raw.current ? buildSkiGraph(domain, raw.current) : null), [domain])

  function departHere() {
    if (!selected) return
    const point = 'category' in selected ? selected.coords : selected.kind === 'lift' ? selected.coords[selected.coords.length - 1] : selected.segments[0]?.[0]
    if (!point) return
    routeToken.current++
    clearRoute()
    setDeparture({ name: 'kind' in selected && selected.kind === 'lift' ? `sommet de ${selected.name}` : selected.name, point })
    setNavMessage('Départ choisi. Sélectionnez maintenant votre destination.')
  }

  function skiToSelected() {
    const area = domain?.boundary?.polygon
    if (!origin || !selected || !graph || !area) return setNavMessage('Itinéraire indisponible : données ou limite de station manquantes.')
    routeToken.current++
    clearRoute()
    const targets = 'category' in selected ? [selected.coords] : selected.kind === 'lift' ? [selected.coords[0]] : selected.segments.map((s) => s[0])
    if (!isInsidePolygon(origin, area)) return setNavMessage('Itinéraire refusé : le départ est hors de la limite de la station.')
    const r = skiRoute(graph, origin, targets, level)
    if (!r) return setNavMessage(`Aucun itinéraire trouvé jusqu’au niveau ${level}. Essayez un niveau supérieur ou un autre départ.`)
    if (r.coordinates.length > 1 && !routeWithinArea(r.coordinates, area)) return setNavMessage('Itinéraire refusé : le tracé sort de la limite de la station.')
    setSkiInfo(r)
    setSize('full')
    map.current?.setRoute(r.steps.map((s) => ({ coords: s.coords, walk: s.mode === 'walk' })))
    setNavMessage('')
  }

  async function routeToSelected() {
    const userLocation = origin
    if (!userLocation || !selected) return
    const token = ++routeToken.current
    clearRoute()
    if ('kind' in selected && selected.kind === 'piste') { setNavMessage('À pied, choisissez une remontée ou un service. Pour rejoindre une piste, passez en mode ski.'); return }
    const destination: LngLat | null = 'category' in selected
      ? selected.coords
      : nearestLiftTerminal(selected.coords, userLocation)
    if (!destination) return setNavMessage('Gare de remontée ou point de destination indisponible.')
    const area = domain?.boundary?.polygon
    if (!area) {
      setNavMessage('Navigation désactivée : la limite de la station n’a pas pu être calculée (pistes ou remontées manquantes).')
      return
    }
    if (!isInsidePolygon(userLocation, area) || !isInsidePolygon(destination, area)) {
      setNavMessage('Itinéraire refusé : votre position ou la destination se trouve hors de la limite de la station.')
      return
    }
    setNavMessage('Calcul de l’itinéraire piéton…')
    try {
      let r: RouteResult | null = null
      if (navigator.onLine) {
        try { r = await pedestrianRoute(userLocation, destination) } catch {
          r = raw.current ? localPedestrianRoute(raw.current, userLocation, destination) : null
        }
      } else {
        r = raw.current ? localPedestrianRoute(raw.current, userLocation, destination) : null
      }
      if (!r) throw new Error('Aucun chemin piéton exploitable trouvé. Vérifiez le réseau ou choisissez un autre point.')
      if (!routeWithinArea(r.coordinates, area)) throw new Error('Itinéraire refusé : le tracé calculé sort de la limite de la station.')
      if (token !== routeToken.current) return
      setRouteInfo(r)
      map.current?.setRoute([{ coords: r.coordinates, walk: true }])
      setNavMessage(`${r.source === 'local-osm' ? 'Itinéraire hors ligne' : 'Itinéraire'} : ${r.distanceKm.toFixed(1)} km · ${Math.round(r.durationMin)} min à pied.`)
    } catch (e) { if (token === routeToken.current) setNavMessage((e as Error).message) }
  }
  const selected = useMemo(() => domain?.pistes.find((p) => p.id === selId) ?? domain?.lifts.find((l) => l.id === selId) ?? domain?.pois?.find((p) => p.id === selId) ?? null, [domain, selId])

  const select = (id: string | null) => {
    routeToken.current++
    setSelId(id)
    setNavMessage('')
    clearRoute()
    setPanel(null)
    setQ('')
    if (id) {
      setView('carte')
      setSize('peek')
    }
  }
  // cadrage après l'ouverture de la feuille
  useEffect(() => {
    if (selected) map.current?.focus(selected)
  }, [selected])

  const padding = () => {
    const wide = innerWidth >= 1024
    return wide ? { top: 90, bottom: 40, left: 40, right: innerWidth * 0.4 + 30 } : { top: 80, left: 30, right: 56, bottom: selId ? innerHeight * 0.44 : 90 }
  }

  const list = useMemo(() => {
    if (!domain) return []
    const all = [...domain.pistes.filter((p) => p.named), ...domain.lifts]
    const k = normalize(q)
    return all.filter((x) => !k || normalize(x.name).includes(k) || x.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }, [domain, q])

  const toggleFly = () => {
    if (flying) return map.current?.stopFlyover()
    if (selected && 'kind' in selected && selected.kind === 'piste' && selected.profile) {
      setFlying(true)
      setSize('peek')
      map.current?.flyover(selected.profile.samples.map((s) => s.p), () => setFlying(false))
    }
  }

  const legend = [
    ...(pisteMode === 'pente' ? SLOPE_STEPS : []),
    ...(liftMode === 'age' ? AGE_STEPS : liftMode === 'debit' ? DEBIT_STEPS : []),
  ]
  const Row = ({ it }: { it: (typeof list)[number] }) => (
    <li>
      <button onClick={() => select(it.id)} onPointerEnter={() => map.current?.cursor(it.kind === 'lift' ? it.coords[0] : (it.profile?.samples[0].p ?? null))} className="flex min-h-14 w-full items-center gap-3 border-b border-white/8 text-left">
        {it.kind === 'piste' ? <Balise difficulty={it.difficulty} /> : <span className="size-7 shrink-0 rounded-md border-[3px] border-white" style={{ background: liftColor(it, liftMode) }} />}
        <span className="min-w-0 flex-1">
          <strong className="chiffre block truncate text-lg leading-tight">{it.name}</strong>
          <span className="text-sm text-slate-400">{it.kind === 'piste' ? `${fmt(it.lengthM)} m` : `${it.typeLabel}${it.year ? `, ${it.year}` : ''}`}</span>
        </span>
        {it.kind === 'piste' && it.profile && <span className="text-sm text-slate-300">max {fmt(it.profile.maxSlope)} %</span>}
      </button>
    </li>
  )

  return (
    <main className="relative h-dvh w-screen overflow-hidden">
      <MapView ref={map} station={station} domain={domain} selected={selected} base={base} pisteMode={pisteMode} liftMode={liftMode} noSnow={noSnow} is3d={is3d} padding={padding} onSelect={select} />

      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:w-[60%]">
        <button onClick={() => setPanel(panel === 'stations' ? null : 'stations')} aria-expanded={panel === 'stations'} className="verre pointer-events-auto flex h-12 shrink-0 items-center gap-1.5 rounded-full px-4">
          <img src="./slope-ui.svg" alt="Slope UI" className="-ml-2 size-8" />
          <span className="chiffre text-lg">{station.name}</span>
          <ChevronDown size={18} />
        </button>
        <button onClick={() => { select(null); setView('liste'); setSize('full') }} className="verre pointer-events-auto flex h-12 min-w-0 flex-1 items-center gap-2 rounded-full px-4 text-slate-300">
          <Search size={18} />
          <span className="truncate">Chercher</span>
        </button>
      </header>

      {panel === 'stations' && (
        <div className="verre absolute inset-x-3 top-[calc(env(safe-area-inset-top)+4.5rem)] z-30 max-h-[70dvh] overflow-y-auto rounded-2xl p-3 lg:w-96">
          <p className="mb-2 text-sm text-slate-400">Sorties du Ski Club d’Escalquens</p>
          {STATIONS.map((s) => (
            <button key={s.id} onClick={() => { setStationId(s.id); setPanel(null) }} className="flex min-h-12 w-full items-center justify-between gap-3 border-b border-white/8 text-left">
              <span className="chiffre text-lg">{s.name}</span>
              <span className="text-right text-sm">{s.id === station.id ? 'Station active' : s.outing}</span>
            </button>
          ))}
          <button onClick={() => { setPanel(null); void load() }} className="mt-3 min-h-12 w-full rounded-xl bg-glace font-semibold text-ardoise">Scanner en direct via OSM</button>
          <button onClick={() => void prepareOffline()} className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-white/10 font-semibold"><Download size={18} /> Enregistrer domaine et données essentielles</button>
          {offline && <p role="status" className="mt-2 text-sm text-slate-300">{offline}</p>}
          {offlineRunning && <button onClick={cancelOffline} className="mt-2 min-h-10 w-full rounded-xl border border-white/15 text-sm text-slate-200">Annuler la préparation</button>}
          <p className="mt-2 text-xs leading-relaxed text-slate-500">Le paquet comprend les données du domaine et l’application. Les fonds cartographiques sont conservés au fil de leur consultation ; aucun téléchargement massif de tuiles tierces n’est lancé.</p>
          <button onClick={() => file.current?.click()} className="mt-2 min-h-11 w-full text-sm text-glace">Importer un export Overpass (JSON)</button>
          {domain?.boundary && <p className="mt-2 text-center text-xs text-slate-500">Limite automatique : {(domain.boundary.marginMeters / 1000).toLocaleString('fr-FR')} km autour d’une emprise de {(domain.boundary.extentMeters / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} km. Elle borne la carte et les itinéraires, sans rendre le terrain praticable.</p>}
          {domain && <p className="text-center text-xs text-slate-500">OSM actualisé le {new Date(domain.fetchedAt).toLocaleString('fr-FR')} · {domain.pistes.length} pistes · {domain.lifts.length} remontées · {domain.pois?.length ?? 0} services</p>}
          {!station.verified && <p className="mt-2 text-xs text-amber-200">Zone de cette station pas encore contrôlée avec les données réelles.</p>}
          {([['bulletin', 'Ouvertures du jour'], ['webcams', 'Webcams'], ['observations', 'Observations des skieurs']] as const).map(([key, label]) => station.links?.[key] && (
            <a key={key} className="flex min-h-10 items-center justify-center gap-2 text-sm text-glace" href={station.links[key]} target="_blank" rel="noreferrer">{label} <ExternalLink size={14} /></a>
          ))}
          <div className="mt-2 rounded-xl border border-corail/60 bg-corail/10 p-3 text-sm">
            <a href="tel:112" className="block min-h-8 font-semibold">Secours : appeler le 112</a>
            <p className="text-slate-300">{userLocation ? `Votre position : ${userLocation[1].toFixed(5)}, ${userLocation[0].toFixed(5)}` : 'Touchez « Me localiser » pour afficher vos coordonnées.'}</p>
          </div>
        </div>
      )}
      <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => e.target.files?.[0] && void importFile(e.target.files[0])} />

      {liveWeather && (
        <div className="verre absolute left-3 top-[calc(env(safe-area-inset-top)+4.5rem)] z-10 max-w-[68%] rounded-2xl px-3 py-2 text-xs">
          <div className="flex items-center gap-2"><CloudSnow size={16} /><strong>{Math.round(liveWeather.temperature)} °C · {weatherLabel(liveWeather.code)}</strong></div>
          <p className="mt-1 text-slate-300">Ressenti {Math.round(liveWeather.feelsLike)} °C · Vent {Math.round(liveWeather.wind)} km/h · Rafales {Math.round(liveWeather.gusts)}</p><p className="mt-1 text-slate-300">Neige {liveWeather.snowfall.toFixed(1)} cm · Précipitations {liveWeather.precipitation.toFixed(1)} mm</p>
          <p className="mt-1 text-slate-500">Météo estimée à {Math.round(station.weatherAltitude ?? 1800)} m · Open-Meteo · {Date.now() - liveWeather.fetchedAt > 30 * 60 * 1000 ? 'dernière donnée connue ' : 'reçue à '}{new Date(liveWeather.fetchedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</p>
        </div>
      )}

      <nav aria-label="Réglages de la carte" className="absolute right-3 top-[calc(env(safe-area-inset-top)+4.5rem)] z-10 flex flex-col gap-2 lg:right-[calc(40%+0.75rem)]">
        <button onClick={() => void locate()} aria-label="Me localiser" title="Me localiser" className="grid size-11 place-items-center rounded-full verre"><LocateFixed size={20} /></button>
        {([
          [Layers, 'Couches', () => setPanel(panel === 'layers' ? null : 'layers'), panel === 'layers'],
          [Box, 'Relief 3D', () => set3d(!is3d), is3d],
          [Compass, 'Nord en haut', () => map.current?.north(), false],
          [Maximize, 'Tout le domaine', () => { select(null); map.current?.overview() }, false],
        ] as const).map(([Icon, label, fn, on]) => (
          <button key={label} onClick={fn} aria-label={label} title={label} aria-pressed={on} className={`grid size-11 place-items-center rounded-full ${on ? 'bg-glace text-ardoise' : 'verre'}`}>
            <Icon size={20} />
          </button>
        ))}
      </nav>

      {panel === 'layers' && (
        <div className="verre absolute right-16 top-[calc(env(safe-area-inset-top)+4.5rem)] z-20 w-72 space-y-3 rounded-2xl p-3 lg:right-[calc(40%+4rem)]">
          <p className="text-sm text-slate-400">Fond</p>
          <Segmented<Base> label="Fond de carte" value={base} onChange={setBase} options={[['hiver', 'Hiver'], ['satellite', 'Photo (été)'], ['plan', 'Plan IGN']]} />
          <p className="text-sm text-slate-400">Couleur des pistes</p>
          <Segmented<PisteMode> label="Couleur des pistes" value={pisteMode} onChange={setPisteMode} options={[['officiel', 'Officielle'], ['pente', 'Pente réelle']]} />
          <p className="text-sm text-slate-400">Couleur des remontées</p>
          <Segmented<LiftMode> label="Couleur des remontées" value={liftMode} onChange={setLiftMode} options={online ? [['type', 'Type'], ['age', 'Âge'], ['debit', 'Débit']] : [['type', 'Type']]} />
          {liftMode === 'type' && <p className="text-xs text-slate-400">Orange : cabines. Bleu : siège débrayable. Violet : siège fixe. Gris : pince inconnue. Sombre : téléskis et tapis.</p>}
          <p className="text-xs text-slate-400">La couleur des pistes indique leur difficulté, pas leur ouverture. Les fermetures OSM sont grisées ; un statut inconnu n’est pas considéré ouvert.</p>
          <div className="border-t border-white/10 pt-3"><p className="text-sm font-semibold">Services et points d’intérêt</p><p className="mt-1 text-xs leading-relaxed text-slate-400">Restaurants, cafés, toilettes, parkings, secours, eau potable, refuges, hébergements, commerces, location de ski, gares de remontées, informations, transports et points de vue.</p><p className="mt-2 text-xs text-slate-500">Orange : restauration · bleu : toilettes/eau · violet : parking · rouge : secours · jaune : information · vert : autres services.</p></div>
        </div>
      )}

      {legend.length > 0 && view === 'carte' && !selected && (
        <ul className="verre absolute bottom-20 right-3 z-10 space-y-1 rounded-xl p-2.5 text-xs">
          {legend.map((s) => (
            <li key={s.label} className="flex items-center gap-2">
              <i className="size-2.5 rounded-full ring-1 ring-white/50" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      )}

      {(syncMessage || navMessage) && <div role="status" className="verre absolute bottom-24 left-3 z-20 max-w-[85%] rounded-xl px-3 py-2 text-xs text-slate-200">{navMessage || syncMessage}</div>}
      {status.busy && (
        <p role="status" className="verre absolute left-1/2 top-1/3 z-30 flex w-max max-w-[85%] -translate-x-1/2 items-center gap-3 rounded-full px-5 py-3">
          <span className="size-4 animate-spin rounded-full border-2 border-glace border-t-transparent" /> {status.busy}
        </p>
      )}
      {status.error && (
        <div role="alert" className="verre absolute inset-x-6 top-1/4 z-30 rounded-2xl p-4 lg:w-96">
          <p className="font-semibold text-corail">Les données n’ont pas pu être chargées</p>
          <p className="mt-1 text-sm text-slate-300">{status.error} Vérifiez la connexion, puis réessayez.</p>
          <button onClick={() => void load()} className="mt-3 min-h-12 w-full rounded-xl bg-glace font-semibold text-ardoise">Réessayer</button>
          <button onClick={() => file.current?.click()} className="mt-1 min-h-11 w-full text-sm text-glace">Importer un fichier</button>
        </div>
      )}

      {selected ? (
        <Sheet
          key={selected.id}
          size={size}
          onSize={setSize}
          onClose={() => select(null)}
          header={
            <div className="flex items-center gap-3">
              {'category' in selected ? <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10">•</span> : selected.kind === 'piste' ? <Balise difficulty={selected.difficulty} size={34} /> : <span className="size-8 shrink-0 rounded-md border-[3px] border-white" style={{ background: liftColor(selected, liftMode) }} />}
              <div className="min-w-0 flex-1">
                <h2 className="chiffre truncate text-2xl leading-tight">{selected.name}</h2>
                <p className="text-sm text-slate-400">{'category' in selected ? selected.categoryLabel : selected.kind === 'piste' ? `Piste ${selected.difficulty}` : selected.typeLabel}</p>
              </div>
              <button onClick={() => select(null)} aria-label="Fermer" className="grid size-11 place-items-center rounded-full bg-white/10"><X size={20} /></button>
            </div>
          }
        >
          <div className="mb-3 space-y-2">
            <Segmented<'ski' | 'pied'> label="Mode" value={travel} onChange={(v) => { setTravel(v); clearRoute() }} options={[['ski', 'À ski'], ['pied', 'À pied']]} />
            {travel === 'ski' && <Segmented<Level> label="Difficulté maximale" value={level} onChange={(v) => { setLevel(v); clearRoute() }} options={[['verte', 'Verte'], ['bleue', 'Bleue'], ['rouge', 'Rouge'], ['noire', 'Noire']]} />}
            <div className="flex gap-2">
              <button onClick={departHere} className="min-h-11 flex-1 rounded-xl bg-white/10 text-sm font-semibold">Partir d’ici</button>
              <button disabled={!origin} onClick={() => (travel === 'ski' ? skiToSelected() : void routeToSelected())} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-glace text-sm font-semibold text-ardoise disabled:opacity-40"><RouteIcon size={17} /> Y aller</button>
            </div>
            <p className="text-xs text-slate-400">{departure ? `Départ : ${departure.name}` : userLocation ? 'Départ : ma position' : 'Localisez-vous ou choisissez « Partir d’ici » sur un autre lieu.'}</p>
          </div>
          {skiInfo && (
            <div className="mb-3 rounded-xl bg-white/10 p-3 text-sm">
              <strong>Environ {Math.max(1, Math.round(skiInfo.durationMin))} min · {skiInfo.distanceKm.toFixed(1)} km</strong>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5">{skiInfo.steps.map((s, i) => <li key={i} className={s.mode === 'walk' ? 'text-amber-200' : ''}>{s.instruction}</li>)}</ol>
              {skiInfo.warnings.map((w) => <p key={w} className="mt-2 text-xs text-slate-400">{w}</p>)}
            </div>
          )}
          {routeInfo && <div className="mb-3 rounded-xl bg-white/10 p-3 text-sm"><strong>{routeInfo.distanceKm.toFixed(1)} km · {Math.round(routeInfo.durationMin)} min à pied</strong><ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-300">{routeInfo.instructions.slice(0, 8).map((instruction, i) => <li key={i}>{instruction}</li>)}</ol><p className="mt-2 text-xs text-slate-500">{routeInfo.source === 'local-osm' ? 'Calculé localement à partir des chemins OSM enregistrés.' : 'Calculé par le moteur Valhalla à partir du réseau OpenStreetMap.'} Itinéraire piéton indicatif.</p></div>}
          {'category' in selected ? (
            <div className="space-y-3 text-sm">
              <p className="text-slate-300">{selected.categoryLabel}</p>
              {selected.tags.description && <p>{selected.tags.description}</p>}
              {selected.tags.cuisine && <p>Cuisine : {selected.tags.cuisine}</p>}
              {selected.openingHours && <p>Horaires : {selected.openingHours}</p>}
              {selected.wheelchair && <p>Accessibilité : {selected.wheelchair}</p>}
              {selected.tags.fee && <p>Accès : {selected.tags.fee === 'yes' ? 'payant' : selected.tags.fee === 'no' ? 'gratuit' : selected.tags.fee === 'donation' ? 'sur donation' : selected.tags.fee}</p>}
              {selected.tags.capacity && <p>Capacité : {selected.tags.capacity}</p>}
              {selected.tags.operator && <p>Exploitant : {selected.tags.operator}</p>}
              {(selected.tags['addr:street'] || selected.tags['addr:housenumber']) && <p>Adresse : {[selected.tags['addr:housenumber'], selected.tags['addr:street'], selected.tags['addr:postcode'], selected.tags['addr:city']].filter(Boolean).join(' ')}</p>}
              {selected.phone && <p>Téléphone : {selected.phone}</p>}
              {selected.website && <a className="text-glace" href={selected.website} target="_blank" rel="noreferrer">Site internet <ExternalLink size={13} /></a>}
              <a className="block text-glace" href={`https://www.openstreetmap.org/${selected.id.startsWith('on') ? 'node' : selected.id.startsWith('or') ? 'relation' : 'way'}/${selected.osm}`} target="_blank" rel="noreferrer">Voir la fiche OpenStreetMap</a>
            </div>
          ) : selected.kind === 'piste' ? (
            <PisteDetail item={selected} domain={domain!} onSelect={select} onCursor={(p) => map.current?.cursor(p)} flying={flying} onFly={toggleFly} />
          ) : (
            <LiftDetail item={selected} domain={domain!} onSelect={select} onCursor={(p) => map.current?.cursor(p)} />
          )}
        </Sheet>
      ) : (
        view !== 'carte' && domain && (
          <Sheet
            key={view}
            size={size}
            onSize={setSize}
            onClose={() => setView('carte')}
            header={<h2 className="chiffre text-2xl">{view === 'liste' ? 'Pistes et remontées' : `L’audit d’${station.name}`}</h2>}
          >
            {view === 'liste' ? (
              <>
                <input value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setSize('full')} placeholder="Nom d’une piste ou remontée" aria-label="Rechercher" className="mb-2 h-12 w-full rounded-xl bg-white/10 px-4 text-base outline-glace" />
                <ul>{list.map((it) => <Row key={it.id} it={it} />)}</ul>
                {!list.length && <p className="py-4 text-slate-400">Aucun nom ne correspond.</p>}
                <p className="pt-3 text-xs text-slate-500">
                  Les tronçons sans nom ({domain.pistes.filter((p) => !p.named).length}) restent cliquables sur la carte. <span style={{ color: DIFF_COLOR.inconnue }}>Gris : couleur non renseignée.</span>
                </p>
              </>
            ) : (
              <Audit domain={domain} station={station} noSnow={noSnow} setNoSnow={setNoSnow} onSelect={select} />
            )}
          </Sheet>
        )
      )}

      <nav aria-label="Sections" className="barre">
        {([['carte', 'Carte', MapIcon], ['liste', 'Pistes', List], ['audit', 'Audit', BarChart3]] as const).filter(([v]) => online || v !== 'audit').map(([v, label, Icon]) => (
          <button key={v} aria-current={view === v} onClick={() => { select(null); setView(v); setPanel(null); setSize(v === 'audit' ? 'full' : 'peek') }} className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${view === v ? 'text-glace' : 'text-slate-400'}`}>
            <Icon size={22} />
            {label}
          </button>
        ))}
      </nav>
    </main>
  )
}
