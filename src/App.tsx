import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { BarChart3, ChevronDown, Download, Layers, Share2, Map as MapIcon, Maximize, Search, Settings as SettingsIcon, X, LocateFixed, Route as RouteIcon, CloudSnow, ExternalLink } from 'lucide-react'
import { MapView, liftColor, AGE_STEPS, DEBIT_STEPS, type Base, type LiftMode, type MapApi, type PisteMode } from './components/MapView'
import { Balise, Segmented, Sheet } from './components/ui'
import { StationPicker } from './components/StationPicker'
import { SearchPanel } from './components/SearchPanel'
import { Planner, type End } from './components/Planner'
import { DataManager } from './components/Manage'
import { PoiChips, SettingsView } from './components/SettingsView'
import { GpsAsk, InstallDialog, ShareDialog, SosDialog, Welcome } from './components/Dialogs'
import { findItem, pinPoi, placeOf, type Place } from './lib/places'
import { buildLink, parseLink } from './lib/share'
import { clearSettings, DEFAULTS, loadSettings, saveSettings, type Settings } from './lib/settings'
import { poiGroup } from './lib/poi'
import { fetchPrepared } from './lib/data'
import { isInstalled, isIos, useCanPrompt } from './lib/install'
import { analyze, SLOPE_STEPS } from './lib/analyze'
import { readCache, scan, writeCache, saveMeta, readMeta, type OsmData } from './lib/overpass'
import { STATIONS } from './lib/stations'
import { essentialData } from './lib/offline'
import { buildSkiGraph, meters, pisteEntries, skiRoute, type SkiRoute } from './lib/skiroute'
import type { Domain, LngLat } from './lib/types'
import { fetchLiveWeather, weatherLabel, type LiveWeather } from './lib/live'
import { locateUser, localPedestrianRoute, nearestLiftTerminal, pedestrianRoute, type RouteResult } from './lib/navigation'
import { isInsidePolygon, routeWithinArea } from './lib/geo'
import { expandBounds } from './lib/boundary'

const Audit = lazy(() => import('./components/Audit').then((m) => ({ default: m.Audit })))
const PisteDetail = lazy(() => import('./components/Detail').then((m) => ({ default: m.PisteDetail })))
const LiftDetail = lazy(() => import('./components/Detail').then((m) => ({ default: m.LiftDetail })))
type View = 'carte' | 'audit' | 'route' | 'reglages'
const SHARED = parseLink(location.search)
const SHORTCUT = new URLSearchParams(location.search).get('v') // raccourcis de l'application installée
const nearestStation = (p: LngLat) => STATIONS.reduce((best, s) => (meters(p, s.center!) < meters(p, best.center!) ? s : best))
const useWide = () => {
  const [wide, setWide] = useState(() => matchMedia('(min-width: 1024px)').matches)
  useEffect(() => {
    const media = matchMedia('(min-width: 1024px)')
    const update = () => setWide(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return wide
}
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
  const [settings, setSettings] = useState<Settings>(loadSettings)
  useEffect(() => saveSettings(settings), [settings])
  const patch = (p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p }))
  const shared = useRef(SHARED)
  const sharedPoint = SHARED.pin?.point ?? SHARED.to?.point ?? SHARED.from?.point
  const [stationId, setStationId] = useState(() => {
    if (SHARED.station) return SHARED.station
    if (sharedPoint) return nearestStation(sharedPoint).id
    try { return settings.station ?? 'ax' } catch { return 'ax' }
  })
  const station = STATIONS.find((s) => s.id === stationId) ?? STATIONS[0]
  useEffect(() => patch({ station: station.id }), [station.id])
  const wide = useWide()
  const [domain, setDomain] = useState<Domain | null>(null)
  const [status, setStatus] = useState<{ busy?: string; error?: string }>({ busy: 'Chargement des pistes' })
  const [view, setView] = useState<View>(SHORTCUT === 'route' ? 'route' : 'carte')
  const [selId, setSelId] = useState<string | null>(null)
  const [size, setSize] = useState<'peek' | 'full'>('peek')
  const [base, setBase] = [settings.base as Base, (v: Base) => patch({ base: v })]
  const [pisteMode, setPisteMode] = useState<PisteMode>('officiel')
  const [liftMode, setLiftMode] = useState<LiftMode>('type')
  const [noSnow, setNoSnow] = useState(false)
  const is3d = settings.relief && !settings.eco
  const [panel, setPanel] = useState<'layers' | 'stations' | 'search' | null>(null)
  const [dialog, setDialog] = useState<'gps' | 'sos' | 'install' | null>(SHORTCUT === 'sos' ? 'sos' : null)
  const [sharing, setSharing] = useState<{ url: string; title: string } | null>(null)
  const [installBanner, setInstallBanner] = useState(false)
  const [weatherOpen, setWeatherOpen] = useState(false)
  const gpsAnswer = useRef<((ok: boolean) => void) | null>(null)
  const canPrompt = useCanPrompt()
  const [flying, setFlying] = useState(false)
  const [offline, setOffline] = useState('')
  const [offlineRunning, setOfflineRunning] = useState(false)
  const map = useRef<MapApi>(null)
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
  const [travel, setTravel] = useState<'ski' | 'pied'>(settings.travel)
  useEffect(() => setTravel(settings.travel), [settings.travel])
  const level = settings.level
  const [from, setFrom] = useState<Place | null>(null)
  const [to, setTo] = useState<Place | null>(null)
  const [picking, setPicking] = useState<End | null>(null)
  const [pin, setPin] = useState<{ point: LngLat; name?: string } | null>(null)
  const [toast, setToast] = useState('')
  const [away, setAway] = useState<number | null>(null)
  const [welcome, setWelcome] = useState(() => !settings.welcomeSeen && !SHARED.pin && !SHARED.to && !SHARED.from)
  const closeWelcome = () => { setWelcome(false); patch({ welcomeSeen: true }) }
  useEffect(() => {
    document.documentElement.classList.toggle('grand-texte', settings.bigText)
    document.documentElement.classList.toggle('eco', settings.eco)
  }, [settings.bigText, settings.eco])
  // écran allumé : le verrou tombe quand on quitte l'application, on le reprend au retour
  useEffect(() => {
    if (!settings.keepAwake || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null
    let active = true
    const hold = () => { if (document.visibilityState === 'visible') void navigator.wakeLock.request('screen').then((l) => { if (active) lock = l; else void l.release() }).catch(() => undefined) }
    hold()
    document.addEventListener('visibilitychange', hold)
    return () => { active = false; void lock?.release(); document.removeEventListener('visibilitychange', hold) }
  }, [settings.keepAwake])
  // invitation à installer : une fois que l'application a montré son intérêt, puis deux semaines de silence
  useEffect(() => {
    if (welcome || isInstalled() || Date.now() - settings.installDismissedAt < 14 * 86_400_000 || (!canPrompt && !isIos())) return
    const id = window.setTimeout(() => setInstallBanner(true), 40_000)
    return () => window.clearTimeout(id)
  }, [welcome, canPrompt])
  const dismissInstall = () => { setInstallBanner(false); patch({ installDismissedAt: Date.now() }) }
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
      // données déjà affichées : la mise à jour se fait sans rien bloquer
      if (!hasLocalDomain && loadedStationId.current !== station.id) setStatus({ busy: 'Chargement de la station' })
      let freshData = await fetchPrepared(station.id)
      if (token !== loadToken.current) return
      if (freshData && cached && loadedStationId.current === station.id && freshData.fetchedAt <= cached.fetchedAt) return setStatus({})
      // secours : la collecte en direct couvre la marge maximale, pour les chemins jusqu'au bord de la limite
      freshData ??= await scan(expandBounds(station.bbox!, station.boundary?.maxMarginMeters ?? 0), {
        nordic: station.nordic,
        onRetry: (attempt) => { if (token === loadToken.current && !cached) setStatus({ busy: `Le serveur est chargé, nouvel essai ${attempt}/3` }) },
      })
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
        setSyncMessage(`Données actualisées, mais sauvegarde impossible : ${(cacheError as Error).message}`)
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
    setFrom(null)
    setTo(null)
    setPin(null)
    setPicking(null)
    setAway(null)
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
      setOffline(`Station disponible hors ligne, enregistrée le ${new Date(manifest.createdAt).toLocaleDateString('fr-FR')}.`)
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
      if (!('serviceWorker' in navigator) || !('caches' in window) || !crypto.subtle) throw new Error('Cet appareil ne permet pas l’enregistrement hors ligne.')
      if (!targetData?.elements?.length || !domain) throw new Error('Attendez la fin du chargement des données de la station.')
      setOffline('Préparation…')
      const registration = await navigator.serviceWorker.ready
      if (controller.signal.aborted || token !== offlineToken.current) return
      if (!registration.active) throw new Error('Fermez puis rouvrez l’application, et réessayez.')
      const cacheNames = await caches.keys()
      const precacheName = cacheNames.find((name) => name.includes('precache'))
      if (!precacheName) throw new Error('Fermez puis rouvrez l’application, et réessayez.')
      const shellCache = await caches.open(precacheName)
      const shellInventory = await inspectCache(shellCache)
      const shellEntries = await shellCache.keys()
      const shellUrls = shellInventory.urls
      if (shellEntries.length < 2) throw new Error('Fermez puis rouvrez l’application, et réessayez.')
      if (controller.signal.aborted || token !== offlineToken.current) return

      setOffline('Enregistrement de la station…')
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
      if (!saved?.elements?.length || saved.elements.length !== targetData.elements.length || saved.fetchedAt !== targetData.fetchedAt) throw new Error('L’enregistrement a échoué. Réessayez.')
      const savedBytes = new TextEncoder().encode(JSON.stringify(saved))
      const savedDigest = await crypto.subtle.digest('SHA-256', savedBytes)
      const savedHash = [...new Uint8Array(savedDigest)].map((b) => b.toString(16).padStart(2, '0')).join('')
      if (savedHash !== sha256 || savedBytes.byteLength !== dataBytes) throw new Error('L’enregistrement a échoué. Réessayez.')

      setOffline('Vérification…')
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
      if (!verified?.elements?.length || !verifiedManifest || verifiedManifest.version !== 3 || verifiedManifest.stationId !== targetStation.id || verifiedManifest.sha256 !== sha256 || verifiedManifest.dataBytes !== dataBytes || verifiedManifest.elementCount !== targetData.elements.length || currentInventory?.sha256 !== shellInventory.sha256 || JSON.stringify(currentInventory?.urls) !== JSON.stringify(shellUrls)) throw new Error('La vérification a échoué. Réessayez.')
      setOffline(`Station disponible hors ligne (${(dataBytes / 1024 / 1024).toFixed(1)} Mo). Les fonds de carte (tuiles non consultées) ne sont pas inclus.`)
    } catch (e) {
      if (token === offlineToken.current) setOffline(`Téléchargement interrompu : ${(e as Error).message}`)
    } finally {
      if (token === offlineToken.current) { setOfflineRunning(false); offlineAbort.current = null }
    }
  }

  function cancelOffline() {
    offlineAbort.current?.abort()
    offlineAbort.current = null
    offlineToken.current++
    setOfflineRunning(false)
    setOffline('Téléchargement annulé.')
  }

  const area = domain?.boundary?.polygon
  async function allowGps() {
    try { if ((await navigator.permissions?.query({ name: 'geolocation' }))?.state === 'granted') return true } catch { /* état inconnu : on demande */ }
    setDialog('gps')
    return new Promise<boolean>((ok) => { gpsAnswer.current = ok })
  }
  const answerGps = (ok: boolean) => { setDialog(null); gpsAnswer.current?.(ok); gpsAnswer.current = null }
  async function locate(): Promise<LngLat | null> {
    if (!await allowGps()) return null
    setToast('Recherche de votre position…')
    try {
      const p = await locateUser()
      setUserLocation(p)
      map.current?.setLocation(p)
      const outside = !!area && !isInsidePolygon(p, area)
      // hors station : on ne déplace pas la carte, qui resterait collée à son bord
      setAway(outside ? meters(p, station.center!) / 1000 : null)
      setToast(outside ? '' : 'Position GPS détectée.')
      if (!outside) map.current?.focus({ ...pinPoi(p, 'Ma position'), id: 'position' })
      return p
    } catch (e) { setToast((e as Error).message); return null }
  }

  function clearRoute() {
    routeToken.current++
    setRouteInfo(null)
    setSkiInfo(null)
    setNavMessage('')
    map.current?.setRoute(null)
  }

  const graph = useMemo(() => (domain && raw.current ? buildSkiGraph(domain, raw.current) : null), [domain])

  async function computeRoute(start: Place, end: Place) {
    clearRoute()
    const token = routeToken.current
    const origin = start.me ? userLocation : start.point
    const destination = end.me ? userLocation : end.point
    if (!origin || !destination) return setNavMessage('Position inconnue : touchez « Ma position » à nouveau.')
    if (!area) return setNavMessage('Itinéraire indisponible : la limite de la station n’a pas pu être calculée.')
    if (start.me && userLocation && !isInsidePolygon(userLocation, area)) return setNavMessage('Vous êtes en dehors de la station. Choisissez un autre départ (piste, remontée ou point sur la carte).')
    if (!isInsidePolygon(origin, area)) return setNavMessage('Le départ est en dehors de la station.')
    if (!isInsidePolygon(destination, area)) return setNavMessage('L’arrivée est en dehors de la station.')
    const item = end.id ? findItem(domain, end.id) : undefined
    if (travel === 'ski') {
      if (!graph) return setNavMessage('Itinéraire indisponible : données de la station manquantes.')
      const targets = item && 'kind' in item && item.kind === 'piste' ? pisteEntries(item) : [destination]
      const r = skiRoute(graph, origin, targets, level)
      if (!r) return setNavMessage(`Aucun itinéraire trouvé jusqu’au niveau ${level}. Essayez un niveau supérieur, « À pied » ou un autre départ.`)
      if (r.coordinates.length > 1 && !routeWithinArea(r.coordinates, area)) return setNavMessage('Itinéraire refusé : le tracé sort de la limite de la station.')
      setSkiInfo(r)
      map.current?.setRoute(r.steps.map((s) => ({ coords: s.coords, walk: s.mode === 'walk' })))
      return
    }
    const target = item && 'kind' in item && item.kind === 'lift' ? nearestLiftTerminal(item.coords, origin) ?? destination : destination
    setNavMessage('Calcul de l’itinéraire piéton…')
    try {
      let r: RouteResult | null = null
      if (navigator.onLine) {
        try { r = await pedestrianRoute(origin, target) } catch { r = raw.current ? localPedestrianRoute(raw.current, origin, target) : null }
      } else r = raw.current ? localPedestrianRoute(raw.current, origin, target) : null
      if (token !== routeToken.current) return
      if (!r) throw new Error('Aucun chemin piéton trouvé entre ces deux points.')
      if (!routeWithinArea(r.coordinates, area)) throw new Error('Itinéraire refusé : le tracé calculé sort de la limite de la station.')
      setRouteInfo(r)
      setNavMessage('')
      map.current?.setRoute([{ coords: r.coordinates, walk: true }])
    } catch (e) { if (token === routeToken.current) setNavMessage((e as Error).message) }
  }

  useEffect(() => {
    if (from && to && domain) void computeRoute(from, to)
    else clearRoute()
  }, [from, to, travel, level, graph])

  // mieux vaut prévenir que laisser croire à une panne
  useEffect(() => {
    if (station.closed) setToast(station.closed)
    else if (domain && domain.pistes.filter((p) => p.named).length + domain.lifts.length < 3) setToast('Cette station est encore très peu cartographiée dans OpenStreetMap.')
  }, [domain, station])

  // lien partagé : appliqué une fois la station chargée
  useEffect(() => {
    const link = shared.current
    if (!domain || (!link.pin && !link.to && !link.from)) return
    shared.current = {}
    history.replaceState(null, '', location.pathname)
    if (link.from) setFrom(link.from)
    if (link.to) setTo(link.to)
    if (link.from || link.to) { setView('route'); setSize('peek') }
    else if (link.pin) { setPin(link.pin); setSelId('pin') }
  }, [domain])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(''), 5000)
    return () => window.clearTimeout(id)
  }, [toast])

  const share = (link: Parameters<typeof buildLink>[1], title: string) => setSharing({ url: buildLink(location.href, { station: station.id, ...link }), title })
  const selected = useMemo(() => (selId === 'pin' && pin ? pinPoi(pin.point, pin.name) : selId ? findItem(domain, selId) ?? null : null), [domain, selId, pin])

  const openRoute = () => { setSelId(null); setView('route'); setSize('peek'); setPanel(null) }
  async function placeMe(end: End) {
    const p = userLocation ?? await locate()
    if (p) (end === 'from' ? setFrom : setTo)({ name: 'Ma position', point: p, me: true })
  }
  function goThere() {
    if (!selected) return
    const place = placeOf(selected)
    if (!place) return
    setTo(place)
    if (!from && userLocation && area && isInsidePolygon(userLocation, area)) setFrom({ name: 'Ma position', point: userLocation, me: true })
    openRoute()
  }
  function departHere() {
    if (!selected) return
    const place = placeOf(selected, true)
    if (!place) return
    setFrom(place)
    openRoute()
  }
  function mapTap(id: string | null, point: LngLat) {
    if (picking) {
      const item = id ? findItem(domain, id) : undefined
      const place = item && 'category' in item ? placeOf(item) : { name: 'Point sur la carte', point }
      if (place) (picking === 'from' ? setFrom : setTo)(place)
      setPicking(null)
      return openRoute()
    }
    if (id) return select(id)
    if (selId) return select(null)
    // toucher n'importe où pose un repère, comme dans un GPS
    setPin({ point })
    select('pin')
  }

  const select = (id: string | null) => {
    setSelId(id)
    setPanel(null)
    if (id) {
      setView('carte')
      setSize('peek')
    }
  }
  // cadrage après l'ouverture de la feuille
  useEffect(() => {
    if (selected && (selected.id !== 'pin' || pin?.name)) map.current?.focus(selected)
  }, [selected])

  const sheetView = view
  const padding = () => {
    if (wide) return { top: 60, bottom: 40, left: 40, right: 70 }
    return { top: 130, left: 40, right: 70, bottom: selId || view !== 'carte' ? innerHeight * 0.48 : 90 }
  }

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
  // seuls les services des familles choisies sont dessinés ; la recherche les trouve tous
  const shown = useMemo(() => (domain ? { ...domain, pois: domain.pois?.filter((p) => settings.pois.includes(poiGroup(p.category))) } : null), [domain, settings.pois])
  const pickStation = (id: string) => { setStationId(id); setView('carte'); setPanel(null) }
  const goTab = (v: View) => { select(null); setView(v); setPicking(null); setSize(v === 'reglages' ? 'full' : 'peek') }
  const showMapTools = wide || (!selected && view === 'carte')
  const round = 'grid size-12 place-items-center rounded-full shadow-lg'

  const stationSection = (
    <section className="space-y-2">
      <button onClick={() => setPanel('stations')} className="flex w-full items-center gap-2 text-left"><span className="chiffre flex-1 truncate text-2xl">{station.name}</span><span className="text-sm text-glace">Changer</span></button>
      {station.closed && <p className="rounded-xl bg-white/10 p-3 text-sm">{station.closed}</p>}
      <button onClick={() => void prepareOffline()} disabled={offlineRunning} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-glace font-semibold text-ardoise disabled:opacity-60"><Download size={18} /> Télécharger pour le hors ligne</button>
      {offline && <p role="status" className="text-sm text-slate-300">{offline}</p>}
      {offlineRunning && <button onClick={cancelOffline} className="min-h-10 w-full rounded-xl border border-white/15 text-sm">Annuler</button>}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => share({}, `Schuss : ${station.name}`)} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold"><Share2 size={16} /> Partager</button>
        <button onClick={() => { setView('audit'); setSize('full') }} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-white/10 text-sm font-semibold"><BarChart3 size={16} /> En chiffres</button>
      </div>
      <div className="flex flex-wrap justify-center gap-x-5">
        {([['bulletin', 'Ouvertures du jour'], ['webcams', 'Webcams'], ['observations', 'Neige']] as const).map(([key, label]) => station.links?.[key] && (
          <a key={key} className="flex min-h-10 items-center gap-1.5 text-sm text-glace" href={station.links[key]} target="_blank" rel="noreferrer">{label} <ExternalLink size={13} /></a>
        ))}
      </div>
    </section>
  )

  return (
    <main className="relative h-dvh w-screen overflow-hidden">
      <div className="absolute inset-0 lg:left-[26rem]">
        <MapView ref={map} station={station} domain={shown} selected={selected} base={base} pisteMode={pisteMode} liftMode={liftMode} noSnow={noSnow} is3d={is3d} padding={padding} onSelect={mapTap}
          markers={[...(from ? [{ point: from.point, color: '#10B981' }] : []), ...(to ? [{ point: to.point, color: '#F43F5E' }] : []), ...(selected && 'category' in selected ? [{ point: selected.coords, color: '#38BDF8' }] : [])]} />
      </div>
      <div className="absolute inset-x-0 top-0 z-30 h-[env(safe-area-inset-top)] bg-ardoise" />
      <div className="absolute inset-y-0 left-0 hidden w-[26rem] border-r border-white/15 bg-ardoise lg:block" />

      <header className="pointer-events-none absolute inset-x-0 top-0 z-20 px-3 pt-[calc(env(safe-area-inset-top)+0.6rem)] lg:w-[26rem]">
        <div className="verre pointer-events-auto flex h-14 items-center gap-2 rounded-full pl-2 pr-1 shadow-lg">
          <button onClick={() => setPanel('search')} aria-label="Rechercher" className="flex h-full min-w-0 flex-1 items-center gap-2 text-left">
            <img src="./schuss.svg" alt="Schuss" className="size-10 rounded-full" />
            <span className="min-w-0 flex-1 truncate text-slate-300">Piste, resto, station…</span>
            <Search size={18} className="shrink-0 text-slate-400" />
          </button>
          <button onClick={() => setPanel('stations')} aria-label={`Station : ${station.name}. Changer`} className="flex h-11 max-w-[45%] items-center gap-1 rounded-full bg-white/10 px-3">
            <span className="chiffre truncate">{station.name}</span><ChevronDown size={16} className="shrink-0" />
          </button>
        </div>
      </header>

      {panel === 'stations' && (
        <StationPicker stations={STATIONS} current={station.id} favorites={settings.favorites} position={userLocation} onPick={pickStation}
          onFavorite={(id) => patch({ favorites: settings.favorites.includes(id) ? settings.favorites.filter((f) => f !== id) : [...settings.favorites, id] })}
          onLocate={() => void locate()} onClose={() => setPanel(null)} />
      )}
      {panel === 'search' && <SearchPanel domain={domain} stations={STATIONS} onItem={select} onStation={pickStation} onClose={() => setPanel(null)} />}

      {liveWeather && settings.weather && !settings.eco && showMapTools && (
        <button onClick={() => setWeatherOpen(!weatherOpen)} aria-expanded={weatherOpen} className="verre absolute left-3 top-[calc(env(safe-area-inset-top)+4.75rem)] z-10 max-w-[70%] rounded-2xl px-3 py-2 text-left text-xs lg:left-[26.75rem] lg:top-3">
          <span className="flex items-center gap-2 text-sm font-semibold"><CloudSnow size={16} />{Math.round(liveWeather.temperature)} °C{weatherOpen ? ` · ${weatherLabel(liveWeather.code)}` : ''}</span>
          {weatherOpen && <span className="mt-1 block text-slate-300">Ressenti {Math.round(liveWeather.feelsLike)} °C · vent {Math.round(liveWeather.wind)} km/h (rafales {Math.round(liveWeather.gusts)})<br />Neige {liveWeather.snowfall.toFixed(1)} cm · vers {Math.round(station.weatherAltitude ?? 1800)} m, à {new Date(liveWeather.fetchedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>}
        </button>
      )}

      {showMapTools && (
        <nav aria-label="Outils de la carte" className="absolute right-3 top-[calc(env(safe-area-inset-top)+4.75rem)] z-10 flex flex-col gap-2 lg:top-3">
          <button onClick={() => void locate()} aria-label="Me localiser" className={`${round} verre`}><LocateFixed size={21} /></button>
          <button onClick={() => setPanel(panel === 'layers' ? null : 'layers')} aria-label="Affichage de la carte" aria-pressed={panel === 'layers'} className={`${round} ${panel === 'layers' ? 'bg-glace text-ardoise' : 'verre'}`}><Layers size={21} /></button>
          <button onClick={() => { select(null); map.current?.overview() }} aria-label="Voir tout le domaine" className={`${round} verre`}><Maximize size={21} /></button>
          <button onClick={() => setDialog('sos')} aria-label="Urgence" className={`${round} bg-corail text-sm font-bold text-white`}>SOS</button>
        </nav>
      )}

      {panel === 'layers' && (
        <div className="verre absolute right-[4.25rem] top-[calc(env(safe-area-inset-top)+4.75rem)] z-20 max-h-[60dvh] w-72 space-y-3 overflow-y-auto rounded-2xl p-3 lg:top-3">
          <Segmented<Base> label="Fond de carte" value={base} onChange={setBase} options={[['hiver', 'Hiver'], ['satellite', 'Photo'], ['plan', 'Plan IGN']]} />
          <Segmented<'3d' | '2d'> label="Relief" value={is3d ? '3d' : '2d'} onChange={(v) => patch({ relief: v === '3d', eco: v === '3d' ? false : settings.eco })} options={[['3d', 'Relief 3D'], ['2d', 'À plat']]} />
          <p className="text-sm text-slate-400">Sur la carte</p>
          <PoiChips value={settings.pois} onChange={(pois) => patch({ pois })} />
          <p className="text-sm text-slate-400">Couleur des pistes</p>
          <Segmented<PisteMode> label="Couleur des pistes" value={pisteMode} onChange={setPisteMode} options={[['officiel', 'Difficulté'], ['pente', 'Pente réelle']]} />
          <p className="text-sm text-slate-400">Couleur des remontées</p>
          <Segmented<LiftMode> label="Couleur des remontées" value={liftMode} onChange={setLiftMode} options={online ? [['type', 'Type'], ['age', 'Âge'], ['debit', 'Débit']] : [['type', 'Type']]} />
          {liftMode === 'type' && <p className="text-xs text-slate-400">Orange : cabines. Bleu : siège débrayable. Violet : siège fixe. Sombre : téléskis et tapis.</p>}
          <button onClick={() => { map.current?.north(); setPanel(null) }} className="min-h-10 w-full rounded-xl bg-white/10 text-sm font-semibold">Remettre le nord en haut</button>
        </div>
      )}

      {legend.length > 0 && showMapTools && (
        <ul className="verre absolute bottom-24 right-3 z-10 space-y-1 rounded-xl p-2.5 text-xs">
          {legend.map((s) => <li key={s.label} className="flex items-center gap-2"><i className="size-2.5 rounded-full ring-1 ring-white/50" style={{ background: s.color }} />{s.label}</li>)}
        </ul>
      )}

      {(toast || syncMessage) && <div role="status" className="verre apparait absolute left-3 right-3 top-[calc(env(safe-area-inset-top)+4.75rem)] z-30 mx-auto flex max-w-sm items-center gap-2 rounded-2xl py-1 pl-3 text-sm lg:left-[27rem]">
        <span className="min-w-0 flex-1 break-words py-1">{toast || syncMessage}</span>
        {toast === 'Position GPS détectée.' && userLocation && <button onClick={() => share({ pin: { point: userLocation, name: 'Je suis ici' } }, 'Ma position')} className="min-h-10 shrink-0 font-semibold text-glace">Partager</button>}
        <button onClick={() => { setToast(''); setSyncMessage('') }} aria-label="Fermer le message" className="grid size-10 shrink-0 place-items-center"><X size={16} /></button>
      </div>}
      {installBanner && !selected && view === 'carte' && !panel && (
        <div className="verre apparait absolute inset-x-3 bottom-[calc(var(--barre)+0.75rem)] z-20 flex items-center gap-3 rounded-2xl p-3 lg:left-[27rem] lg:right-auto lg:w-96">
          <img src="./icon-192.png" alt="" className="size-11 rounded-xl" />
          <p className="min-w-0 flex-1 text-sm"><strong>Gardez Schuss sous la main</strong><span className="block text-slate-300">Même sans réseau sur les pistes</span></p>
          <button onClick={() => { dismissInstall(); setDialog('install') }} className="min-h-10 rounded-xl bg-glace px-3 text-sm font-semibold text-ardoise">Installer</button>
          <button onClick={dismissInstall} aria-label="Plus tard" className="grid size-9 place-items-center"><X size={16} /></button>
        </div>
      )}
      {away !== null && userLocation && (() => {
        const near = nearestStation(userLocation)
        return (
          <div role="alertdialog" aria-label="Hors de la station" className="verre absolute inset-x-4 top-1/4 z-30 rounded-2xl p-4 lg:left-[28rem] lg:right-auto lg:w-96">
            <p className="font-semibold">Vous êtes en dehors de {station.name}</p>
            <p className="mt-1 text-sm text-slate-300">Vous êtes à environ {away < 10 ? away.toFixed(1) : Math.round(away)} km. Vous pouvez préparer un itinéraire en choisissant le départ sur la carte.</p>
            {near.id !== station.id && meters(userLocation, near.center!) < 15000 && <button onClick={() => setStationId(near.id)} className="mt-3 min-h-11 w-full rounded-xl bg-glace font-semibold text-ardoise">Aller à {near.name}</button>}
            <div className="mt-2 flex gap-2">
              <button onClick={() => share({ pin: { point: userLocation, name: 'Je suis ici' } }, 'Ma position')} className="min-h-11 flex-1 rounded-xl bg-white/10 text-sm font-semibold">Partager ma position</button>
              <button onClick={() => setAway(null)} className="min-h-11 flex-1 rounded-xl bg-white/10 text-sm font-semibold">Compris</button>
            </div>
          </div>
        )
      })()}
      {picking && (
        <div className="verre absolute left-1/2 top-[calc(env(safe-area-inset-top)+4.5rem)] z-30 flex w-[min(92%,24rem)] -translate-x-1/2 items-center justify-between gap-3 rounded-full py-1 pl-4 pr-1 text-sm lg:left-[calc(50%+13rem)]">
          <span>Touchez la carte : {picking === 'from' ? 'départ' : 'arrivée'}</span>
          <button onClick={() => { setPicking(null); openRoute() }} className="min-h-10 rounded-full bg-white/10 px-4 font-semibold">Annuler</button>
        </div>
      )}
      {status.busy && (
        <p role="status" className="verre absolute left-1/2 top-1/3 z-30 flex w-max max-w-[85%] -translate-x-1/2 items-center gap-3 rounded-full px-5 py-3">
          <span className="size-4 animate-spin rounded-full border-2 border-glace border-t-transparent" /> {status.busy}
        </p>
      )}
      {status.error && (
        <div role="alert" className="verre absolute inset-x-6 top-1/4 z-30 rounded-2xl p-4 lg:left-[28rem] lg:right-auto lg:w-96">
          <button onClick={() => setStatus({})} aria-label="Fermer" className="absolute right-2 top-2 grid size-10 place-items-center rounded-full bg-white/10"><X size={18} /></button>
          <p className="pr-12 font-semibold text-corail">Impossible de charger la station</p>
          <p className="mt-1 text-sm text-slate-300">{status.error}</p>
          <button onClick={() => void load()} className="mt-3 min-h-12 w-full rounded-xl bg-glace font-semibold text-ardoise">Réessayer</button>
        </div>
      )}

      {picking && !wide ? null : selected ? (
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
          <div className="mb-3 flex gap-2">
            <button onClick={goThere} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-glace text-sm font-semibold text-ardoise"><RouteIcon size={17} /> Y aller</button>
            <button onClick={departHere} className="min-h-11 flex-1 rounded-xl bg-white/10 text-sm font-semibold">Partir d’ici</button>
            <button onClick={() => { const place = placeOf(selected); if (place) share({ pin: { point: place.point, name: selected.name } }, selected.name) }} aria-label="Partager" className="grid size-11 place-items-center rounded-xl bg-white/10"><Share2 size={18} /></button>
          </div>
          <Suspense fallback={null}>
          {selected.id === 'pin' ? null : 'category' in selected ? (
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
          </Suspense>
        </Sheet>
      ) : (
        sheetView !== 'carte' && (
          <Sheet
            key={sheetView}
            size={size}
            onSize={setSize}
            onClose={() => setView('carte')}
            header={<div className="flex items-center justify-between"><h2 className="chiffre truncate text-2xl">{{ audit: `${station.name} en chiffres`, route: 'Itinéraire', reglages: 'Réglages' }[sheetView]}</h2><button onClick={() => setView('carte')} aria-label="Fermer" className="grid size-10 shrink-0 place-items-center rounded-full bg-white/10"><X size={18} /></button></div>}
          >
            {sheetView === 'route' ? (
              <Planner domain={domain} from={from} to={to} travel={travel} level={level} ski={skiInfo} foot={routeInfo} message={navMessage}
                onPlace={(end, place) => (end === 'from' ? setFrom : setTo)(place)}
                onMe={(end) => void placeMe(end)}
                onPickOnMap={(end) => { setPicking(end); if (!wide) setSize('peek') }}
                onSwap={() => { setFrom(to); setTo(from) }}
                onTravel={setTravel}
                onLevel={(v) => patch({ level: v })}
                onShare={() => from && to && share({ from, to }, `Itinéraire vers ${to.name}`)} />
            ) : sheetView === 'audit' ? (
              domain && <Suspense fallback={null}><Audit domain={domain} station={station} noSnow={noSnow} setNoSnow={setNoSnow} onSelect={select} /></Suspense>
            ) : (
              <SettingsView settings={settings} onChange={patch} stationSection={stationSection}
                onInstall={() => setDialog('install')}
                onReset={() => { clearSettings(); setSettings({ ...DEFAULTS, welcomeSeen: true, station: station.id }) }}
                storageSection={<section><h3 className="mb-1.5 text-sm font-semibold text-slate-400">Stockage</h3><DataManager stations={STATIONS} version={offline + (domain?.fetchedAt ?? '')} onOpen={pickStation}
                  onDeleted={(ids) => { if (ids.includes(station.id)) setOffline('') }} /></section>}
                footer={<>
                  {domain && <p>Cartes mises à jour le {new Date(domain.fetchedAt).toLocaleDateString('fr-FR')} · {domain.pistes.filter((p) => p.named).length} pistes · {domain.lifts.length} remontées</p>}
                  <p>Données © contributeurs OpenStreetMap (ODbL). Indications non officielles : suivez le balisage.</p>
                </>} />
            )}
          </Sheet>
        )
      )}

      <nav aria-label="Sections" className="barre">
        {([['carte', 'Carte', MapIcon], ['route', 'Itinéraire', RouteIcon], ['reglages', 'Réglages', SettingsIcon]] as const).map(([v, label, Icon]) => {
          const on = v === 'reglages' ? view === 'reglages' || view === 'audit' : view === v
          return (
            <button key={v} aria-current={on} onClick={() => goTab(v)} className={`flex flex-1 flex-col items-center justify-center gap-0.5 text-xs font-semibold ${on ? 'text-glace' : 'text-slate-400'}`}>
              <Icon size={22} />{label}
            </button>
          )
        })}
      </nav>

      {welcome && <Welcome onStation={() => { closeWelcome(); setPanel('stations') }} onClose={closeWelcome} />}
      {dialog === 'gps' && <GpsAsk onCancel={() => answerGps(false)} onContinue={() => answerGps(true)} />}
      {dialog === 'sos' && <SosDialog position={userLocation} station={station.name} onLocate={() => void locate()} onClose={() => setDialog(null)} />}
      {dialog === 'install' && <InstallDialog onClose={() => setDialog(null)} />}
      {sharing && <ShareDialog {...sharing} onClose={() => setSharing(null)} />}
    </main>
  )
}
