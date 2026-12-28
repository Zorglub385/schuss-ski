// MapContainer : relief 3D, couches et sélection tactile
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { along, lineString, bearing as turfBearing } from '@turf/turf'
import { DIFF_COLOR, liftColor, slopeColor } from '../lib/analyze'
export { liftColor } from '../lib/analyze'
import { DEM_URL } from '../lib/dem'
import { expandBounds } from '../lib/boundary'
import type { GeoBounds } from '../lib/geo'
import type { Domain, Lift, LngLat, Piste, Poi, Sample } from '../lib/types'
import type { Station } from '../lib/stations'

maplibregl.setWorkerUrl(workerUrl)

export type Base = 'hiver' | 'satellite' | 'plan'
export type PisteMode = 'officiel' | 'pente'
export type LiftMode = 'type' | 'age' | 'debit'

export interface MapApi {
  focus(item: Piste | Lift | Poi): void
  overview(): void
  north(): void
  cursor(p: LngLat | null): void
  flyover(coords: LngLat[], done: () => void): void
  stopFlyover(): void
  setLocation(p: LngLat | null): void
  setRoute(parts: { coords: LngLat[]; walk: boolean }[] | null): void
}

interface Props {
  station: Station
  domain: Domain | null
  selected: Piste | Lift | Poi | null
  base: Base
  pisteMode: PisteMode
  liftMode: LiftMode
  noSnow: boolean
  is3d: boolean
  padding: () => { top: number; bottom: number; left: number; right: number }
  onSelect(id: string | null, at: LngLat): void
  markers: { point: LngLat; color: string }[]
}

export const AGE_STEPS = [
  { from: 0, color: '#F43F5E', label: 'avant 1985' },
  { from: 1985, color: '#FB923C', label: '1985 à 1999' },
  { from: 2000, color: '#FACC15', label: '2000 à 2009' },
  { from: 2010, color: '#10B981', label: '2010 et après' },
]
export const DEBIT_STEPS = [
  { from: 0, color: '#7DD3FC', label: 'moins de 900/h' },
  { from: 900, color: '#38BDF8', label: '900 à 1 800/h' },
  { from: 1800, color: '#8B5CF6', label: '1 800 à 2 400/h' },
  { from: 2400, color: '#D946EF', label: '2 400/h et plus' },
]
const ign = (layer: string, fmt: string) =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/${fmt}`
export const ORTHO_URL = ign('ORTHOIMAGERY.ORTHOPHOTOS', 'jpeg')
export const PLAN_URL = ign('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'png')

/** MapLibre ne borne la caméra que par un rectangle : on laisse un peu d'air autour de la limite. */
function cameraBounds(station: Station, domain: Domain | null): maplibregl.LngLatBounds | undefined {
  const box: GeoBounds | undefined = domain?.boundary
    ? expandBounds(domain.boundary.bounds, domain.boundary.extentMeters / 2)
    : station.bbox && expandBounds(station.bbox, (station.boundary?.maxMarginMeters ?? 0) * 2)
  return box && new maplibregl.LngLatBounds([box[1], box[0]], [box[3], box[2]])
}

const empty: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }
const fc = (features: GeoJSON.Feature[]): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features })
const line = (coordinates: LngLat[], properties: object): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates } })
const point = (coordinates: LngLat, properties: object): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates } })

const dem = (): maplibregl.RasterDEMSourceSpecification => ({ type: 'raster-dem', tiles: [DEM_URL], encoding: 'terrarium', tileSize: 256, maxzoom: 14, attribution: 'Relief : Terrain Tiles (Mapzen, AWS)' })
const raster = (url: string, maxzoom: number, minzoom = 9): maplibregl.RasterSourceSpecification => ({ type: 'raster', tiles: [url], tileSize: 256, minzoom, maxzoom, attribution: '© IGN Géoplateforme' })

const style: maplibregl.StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    terrain: dem(),
    shade: dem(),
    tint: dem(),
    satellite: raster(ORTHO_URL, 15, 10),
    plan: raster(PLAN_URL, 16),
    outdoor: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: '© contributeurs OpenStreetMap · OpenMapTiles' },
    areas: { type: 'geojson', data: empty, attribution: '© contributeurs OpenStreetMap' },
    pistes: { type: 'geojson', data: empty, attribution: '© contributeurs OpenStreetMap' },
    lifts: { type: 'geojson', data: empty, attribution: '© contributeurs OpenStreetMap' },
    ends: { type: 'geojson', data: empty, attribution: '© contributeurs OpenStreetMap' },
    labels: { type: 'geojson', data: empty, attribution: '© contributeurs OpenStreetMap' },
    steep: { type: 'geojson', data: empty, attribution: '© contributeurs OpenStreetMap' },
    cursor: { type: 'geojson', data: empty, attribution: '© contributeurs OpenStreetMap' },
    pois: { type: 'geojson', data: empty, cluster: true, clusterRadius: 44, clusterMaxZoom: 14, attribution: '© contributeurs OpenStreetMap' },
    boundary: { type: 'geojson', data: empty },
    user: { type: 'geojson', data: empty },
    route: { type: 'geojson', data: empty, attribution: 'Itinéraire : © contributeurs OpenStreetMap' },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#B9C7D6' } },
    {
      id: 'neige',
      type: 'color-relief',
      source: 'tint',
      layout: { visibility: 'none' },
      paint: {
        'color-relief-color': ['interpolate', ['linear'], ['elevation'], 500, '#4B6456', 1000, '#5F7A68', 1450, '#90A596', 1800, '#D3DEE6', 2200, '#F4F8FB', 3000, '#FFFFFF'],
      },
    },
    { id: 'satellite', type: 'raster', source: 'satellite' },
    { id: 'plan', type: 'raster', source: 'plan', layout: { visibility: 'none' } },
    { id: 'shade', type: 'hillshade', source: 'shade', paint: { 'hillshade-exaggeration': 0.55, 'hillshade-shadow-color': '#1E3350', 'hillshade-highlight-color': '#FFFFFF', 'hillshade-illumination-direction': 315 } },
    { id: 'outdoor-forest', type: 'fill', source: 'outdoor', 'source-layer': 'landcover', minzoom: 8, filter: ['match', ['get', 'class'], ['wood', 'forest'], true, false], paint: { 'fill-color': '#54765D', 'fill-opacity': 0.62 } },
    { id: 'outdoor-park', type: 'fill', source: 'outdoor', 'source-layer': 'park', minzoom: 8, paint: { 'fill-color': '#77966C', 'fill-opacity': 0.38 } },
    { id: 'outdoor-water', type: 'fill', source: 'outdoor', 'source-layer': 'water', minzoom: 7, paint: { 'fill-color': '#83B9D2', 'fill-opacity': 0.72 } },
    { id: 'outdoor-waterway', type: 'line', source: 'outdoor', 'source-layer': 'waterway', minzoom: 10, paint: { 'line-color': '#79B5D2', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 16, 2.2], 'line-opacity': 0.9 } },
    { id: 'outdoor-building', type: 'fill', source: 'outdoor', 'source-layer': 'building', minzoom: 13, paint: { 'fill-color': '#B7AFA1', 'fill-opacity': 0.72, 'fill-outline-color': '#8B8174' } },
    { id: 'outdoor-roads', type: 'line', source: 'outdoor', 'source-layer': 'transportation', minzoom: 9, filter: ['match', ['get', 'class'], ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service', 'track', 'path'], true, false], paint: { 'line-color': ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], '#F2E6C9', ['secondary', 'tertiary', 'minor'], '#D8D1C2', ['service', 'track', 'path'], '#A9A18F', '#D8D1C2'], 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 0.35, 15, 2.2], 'line-opacity': 0.9 } },
    { id: 'boundary-mask', type: 'fill', source: 'boundary', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#0F172A', 'fill-opacity': 0.55 } },
    { id: 'boundary-line', type: 'line', source: 'boundary', filter: ['==', ['geometry-type'], 'LineString'], paint: { 'line-color': '#38BDF8', 'line-width': 2, 'line-dasharray': [3, 2] } },
    { id: 'areas', type: 'fill', source: 'areas', paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.22 } },
    { id: 'area-hit', type: 'fill', source: 'areas', paint: { 'fill-color': '#000000', 'fill-opacity': 0.01 } },
    { id: 'glow', type: 'line', source: 'pistes', filter: ['==', ['get', 'id'], ''], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FDE047', 'line-width': 18, 'line-blur': 6 } },
    { id: 'liftglow', type: 'line', source: 'lifts', filter: ['==', ['get', 'id'], ''], layout: { 'line-cap': 'round' }, paint: { 'line-color': '#FDE047', 'line-width': 18, 'line-blur': 6 } },
    { id: 'piste-casing', type: 'line', source: 'pistes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 9] } },
    { id: 'piste', type: 'line', source: 'pistes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['case', ['==', ['get', 'status'], 'closed'], '#64748B', ['==', ['get', 'status'], 'temporary'], '#F59E0B', ['get', 'color']], 'line-opacity': ['case', ['==', ['get', 'status'], 'closed'], 0.75, 1], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.8, 16, 6] } },
    { id: 'lift-casing', type: 'line', source: 'lifts', paint: { 'line-color': '#0F172A', 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 3.5, 16, 7] } },
    { id: 'lift', type: 'line', source: 'lifts', paint: { 'line-color': ['case', ['==', ['get', 'status'], 'closed'], '#64748B', ['==', ['get', 'status'], 'temporary'], '#F59E0B', ['get', 'color']], 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.8, 16, 3.5] } },
    { id: 'ends', type: 'circle', source: 'ends', minzoom: 13.5, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 16, 6], 'circle-color': '#FFFFFF', 'circle-stroke-color': '#0F172A', 'circle-stroke-width': 2 } },
    { id: 'steep', type: 'line', source: 'steep', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#FDE047', 'line-width': 5, 'line-dasharray': [0.5, 1.6] } },
    { id: 'piste-hit', type: 'line', source: 'pistes', paint: { 'line-width': 22, 'line-opacity': 0.01, 'line-color': '#000' } },
    { id: 'lift-hit', type: 'line', source: 'lifts', paint: { 'line-width': 22, 'line-opacity': 0.01, 'line-color': '#000' } },
    { id: 'labels', type: 'symbol', source: 'labels', minzoom: 13.8, layout: { 'icon-image': ['get', 'icon'], 'symbol-sort-key': ['get', 'rank'], 'icon-padding': 4 } },
    { id: 'route-walk', type: 'line', source: 'route', filter: ['==', ['get', 'walk'], true], layout: { 'line-join': 'round' }, paint: { 'line-color': '#EA580C', 'line-width': 6, 'line-dasharray': [1, 1] } },
    { id: 'route-line', type: 'line', source: 'route', filter: ['==', ['get', 'walk'], false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FDE047', 'line-width': 6, 'line-opacity': 0.95 } },
    { id: 'poi-cluster', type: 'circle', source: 'pois', minzoom: 11.5, filter: ['has', 'point_count'], paint: { 'circle-color': '#334155', 'circle-radius': ['step', ['get', 'point_count'], 15, 10, 19, 30, 23], 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 2 } },
    { id: 'poi-cluster-count', type: 'symbol', source: 'pois', minzoom: 11.5, filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 11, 'text-font': ['Noto Sans Bold'] }, paint: { 'text-color': '#FFFFFF' } },
    { id: 'poi-dot', type: 'circle', source: 'pois', minzoom: 13.2, filter: ['!', ['has', 'point_count']], paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 7], 'circle-color': ['match', ['get', 'category'], 'restaurant', '#F97316', 'toilets', '#38BDF8', 'parking', '#A78BFA', 'first_aid', '#EF4444', 'water', '#06B6D4', 'information', '#FACC15', 'ski_rental', '#F59E0B', '#22C55E'], 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 1.5 } },
    { id: 'poi-hit', type: 'circle', source: 'pois', minzoom: 13.2, filter: ['!', ['has', 'point_count']], paint: { 'circle-radius': 14, 'circle-color': '#000000', 'circle-opacity': 0.01 } },
    { id: 'poi-cluster-hit', type: 'circle', source: 'pois', minzoom: 11.5, filter: ['has', 'point_count'], paint: { 'circle-radius': 24, 'circle-color': '#000000', 'circle-opacity': 0.01 } },
    { id: 'user-dot', type: 'circle', source: 'user', paint: { 'circle-radius': 8, 'circle-color': '#2563EB', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3 } },
    { id: 'cursor', type: 'circle', source: 'cursor', paint: { 'circle-radius': 9, 'circle-color': '#FDE047', 'circle-stroke-color': '#0F172A', 'circle-stroke-width': 3 } },
  ],
  sky: { 'sky-color': '#38659C', 'horizon-color': '#D6E6F5', 'fog-color': '#D6E6F5', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.85 },
}

/** Balise : pastille de la couleur de la piste, ou cartouche de remontée. */
function addBadge(map: maplibregl.Map, id: string, text: string, color: string, round: boolean) {
  if (map.hasImage(id)) return
  const r = 2
  const c = document.createElement('canvas')
  const x = c.getContext('2d')!
  const font = `700 ${12 * r}px "Barlow Semi Condensed", sans-serif`
  x.font = font
  const dot = round ? 14 * r : 0
  c.width = Math.ceil(x.measureText(text).width) + dot + 14 * r
  c.height = 20 * r
  x.font = font
  x.fillStyle = round ? '#FFFFFF' : '#0F172A'
  x.beginPath()
  x.roundRect(0, 0, c.width, c.height, round ? c.height / 2 : 4 * r)
  x.fill()
  if (round) {
    x.fillStyle = color
    x.beginPath()
    x.arc(10 * r, c.height / 2, 6 * r, 0, 7)
    x.fill()
  }
  x.fillStyle = round ? '#0F172A' : '#FFFFFF'
  x.textBaseline = 'middle'
  x.fillText(text, round ? 7 * r + dot : 7 * r, c.height / 2 + r)
  map.addImage(id, x.getImageData(0, 0, c.width, c.height), { pixelRatio: r })
}

/** Découpe un tronçon en morceaux de même classe de pente. */
function bySlope(s: Sample[], props: object) {
  const out: GeoJSON.Feature[] = []
  let start = 0
  for (let i = 1; i <= s.length - 1; i++) {
    const c = slopeColor(s[start].slope)
    if (i === s.length - 1 || slopeColor(s[i].slope) !== c) {
      out.push(line(s.slice(start, i + 1).map((q) => q.p), { ...props, color: c }))
      start = i
    }
  }
  return out
}

export const MapView = forwardRef<MapApi, Props>(function MapView(props, ref) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const [ready, setReady] = useState(false)
  const raf = useRef(0)
  const latest = useRef(props)
  latest.current = props
  const flyDone = useRef<(() => void) | null>(null)

  const stopFlyover = () => {
    cancelAnimationFrame(raf.current)
    if (flyDone.current) map.current?.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
    flyDone.current?.()
    flyDone.current = null
  }

  useEffect(() => {
    const m = new maplibregl.Map({
      container: box.current!,
      style,
      center: props.station.center ?? [0, 0],
      zoom: 12.4,
      pitch: 62,
      bearing: 190,
      maxPitch: 78,
      minZoom: 10.5,
      maxBounds: cameraBounds(props.station, null),
      maxZoom: 17.5,
      attributionControl: false,
      // au-delà de 2, le téléphone calcule des pixels invisibles et la carte saccade
      pixelRatio: Math.min(devicePixelRatio, 2),
      fadeDuration: 150,
    })
    map.current = m
    m.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left')
    m.on('style.load', () => {
      m.setTerrain({ source: 'terrain', exaggeration: 1.35 })
      setReady(true)
    })
    m.on('load', () => document.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'))
    m.on('click', (e) => {
      const { x, y } = e.point
      const hit = (r: number, layers: string[]) =>
        m.queryRenderedFeatures([[x - r, y - r], [x + r, y + r]], { layers })[0]
      // on privilégie ce qui est exactement sous le doigt avant d'élargir
      const cluster = hit(8, ['poi-cluster-hit'])
      if (cluster && typeof cluster.properties.cluster_id === 'number') {
        const source = m.getSource('pois') as maplibregl.GeoJSONSource
        source.getClusterExpansionZoom(cluster.properties.cluster_id).then((zoom) => {
          m.easeTo({ center: (cluster.geometry as GeoJSON.Point).coordinates as [number, number], zoom: Math.min(zoom, 17.5), duration: 350 })
        }).catch(() => undefined)
        return
      }
      const f =
        hit(2, ['labels']) ?? hit(6, ['poi-hit']) ?? hit(5, ['lift-hit']) ?? hit(5, ['piste-hit', 'area-hit']) ?? hit(14, ['poi-hit', 'lift-hit', 'piste-hit', 'area-hit'])
      latest.current.onSelect((f?.properties.id as string) ?? null, [e.lngLat.lng, e.lngLat.lat])
    })
    if (matchMedia('(pointer: fine)').matches) m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    m.on('touchstart', stopFlyover)
    m.on('mousedown', stopFlyover)
    const ro = new ResizeObserver(() => m.resize())
    ro.observe(box.current!)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf.current)
      m.remove()
    }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m) return
    m.setMaxBounds(cameraBounds(props.station, null))
    if (props.station.center) m.easeTo({ center: props.station.center, zoom: 12.4, duration: 450 })
  }, [props.station.id])

  const src = (id: string) => map.current!.getSource(id) as maplibregl.GeoJSONSource
  const { domain, selected, base, pisteMode, liftMode, noSnow, is3d } = props

  useEffect(() => {
    if (!ready) return
    if (!domain) {
      // changement de station : rien de l'ancienne ne doit rester (voile de limite compris)
      for (const id of ['boundary', 'pistes', 'areas', 'lifts', 'ends', 'labels', 'pois', 'steep', 'cursor', 'route', 'user']) src(id).setData(empty)
      return
    }
    const m = map.current!
    let cancelled = false
    const pistes: GeoJSON.Feature[] = []
    const areas: GeoJSON.Feature[] = []
    const labels: GeoJSON.Feature[] = []
    const poiFeatures: GeoJSON.Feature[] = []
    const lifts: GeoJSON.Feature[] = []
    const ends: GeoJSON.Feature[] = []
    document.fonts.load('700 24px "Barlow Semi Condensed"').catch(() => undefined).then(() => {
      if (cancelled || map.current !== m) return
      for (const p of domain.pistes) {
        if (noSnow && p.snow) continue
        const color = DIFF_COLOR[p.difficulty]
        const props = { id: p.id, status: p.status }
        p.segments.forEach((s, i) => {
          if (pisteMode === 'officiel') pistes.push(line(s, { ...props, color }))
          else if (p.segSamples[i]?.length > 1) pistes.push(...bySlope(p.segSamples[i], props))
          else pistes.push(line(s, { ...props, color }))
        })
        for (const a of p.areas) areas.push({ type: 'Feature', properties: { ...props, color }, geometry: { type: 'Polygon', coordinates: [a] } })
        if (p.named && (p.profile || p.segments.length)) {
          const icon = `p-${p.difficulty}-${p.name}`
          addBadge(m, icon, p.name, color, true)
          const center = p.profile?.samples[Math.floor(p.profile.samples.length / 2)].p ?? p.segments[0][Math.floor(p.segments[0].length / 2)]
          if (center) labels.push(point(center, { id: p.id, icon, rank: 2 }))
        }
      }
      const poiPriority: Record<string, number> = { first_aid: 0, toilets: 1, parking: 2, lift_station: 3, restaurant: 4, information: 5, water: 6 }
      const prioritizedPois = [...(domain.pois ?? [])].sort((a, b) => (poiPriority[a.category] ?? 10) - (poiPriority[b.category] ?? 10) || a.name.localeCompare(b.name, 'fr'))
      for (const poi of prioritizedPois) poiFeatures.push(point(poi.coords, { id: poi.id, name: poi.name, category: poi.category }))
      for (const l of domain.lifts) {
        const color = liftColor(l, liftMode)
        lifts.push(line(l.coords, { id: l.id, color, status: l.status }))
        ends.push(point(l.coords[0], { id: l.id }), point(l.coords[l.coords.length - 1], { id: l.id }))
        const icon = `l-${l.name}`
        addBadge(m, icon, l.name, color, false)
        const top = l.profile?.samples[Math.floor((l.profile.samples.length - 1) * 0.75)].p ?? l.coords[Math.floor(l.coords.length / 2)]
        labels.push(point(top, { id: l.id, icon, rank: 1 }))
      }
      const ring = domain.boundary?.polygon
      const world: LngLat[] = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]
      src('boundary').setData(fc(ring ? [
        { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [world, [...ring].reverse()] } },
        line(ring, {}),
      ] : []))
      m.setMaxBounds(cameraBounds(latest.current.station, domain))
      src('pistes').setData(fc(pistes))
      src('areas').setData(fc(areas))
      src('lifts').setData(fc(lifts))
      src('ends').setData(fc(ends))
      src('labels').setData(fc(labels))
      src('pois').setData(fc(poiFeatures))
    })
    return () => { cancelled = true }
  }, [ready, domain, pisteMode, liftMode, noSnow])

  useEffect(() => {
    if (!ready) return
    const m = map.current!
    const vis = (id: string, on: boolean) => m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
    const winter = base === 'hiver'
    vis('neige', winter)
    vis('satellite', base === 'satellite')
    vis('plan', !winter)
    m.setPaintProperty('bg', 'background-color', winter ? '#E6EEF5' : '#B9C7D6')
    m.setPaintProperty('plan', 'raster-opacity', base === 'satellite' ? 0.28 : 1)
    m.setPaintProperty('shade', 'hillshade-exaggeration', winter ? 0.45 : 0.32)
    // sur fond clair, le liseré des pistes devient sombre pour rester lisible
    m.setPaintProperty('piste-casing', 'line-color', winter ? '#334155' : '#FFFFFF')
    // les aplats vectoriels ne doivent pas recouvrir l'orthophoto
    const column = base === 'hiver' ? 0 : base === 'satellite' ? 1 : 2
    for (const [id, ...opacity] of [['outdoor-forest', 0.45, 0.12, 0.62], ['outdoor-park', 0, 0.08, 0.38], ['outdoor-water', 0.9, 0.35, 0.72], ['outdoor-building', 0.85, 0.3, 0.72]] as const)
      m.setPaintProperty(id, 'fill-opacity', opacity[column])
  }, [ready, base])

  useEffect(() => {
    if (!ready) return
    const m = map.current!
    m.setTerrain(is3d ? { source: 'terrain', exaggeration: 1.35 } : null)
    m.easeTo({ pitch: is3d ? 62 : 0, duration: 600 })
  }, [ready, is3d])

  useEffect(() => {
    if (!ready) return
    const m = map.current!
    const id = selected?.id ?? ''
    m.setFilter('glow', ['==', ['get', 'id'], id])
    m.setFilter('liftglow', ['==', ['get', 'id'], id])
    let steep: GeoJSON.Feature[] = []
    if (selected && 'kind' in selected && selected.kind === 'piste' && selected.profile) {
      const s = selected.profile.samples.filter((q) => Math.abs(q.d - selected.profile!.maxAt) <= 45)
      if (s.length > 1) steep = [line(s.map((q) => q.p), {})]
    }
    src('steep').setData(fc(steep))
    src('cursor').setData(empty)
    stopFlyover()
  }, [ready, selected])

  const fit = (coords: LngLat[], bearing?: number, maxZoom = 15, flat = false) => {
    if (!coords.length) return
    const m = map.current!
    // MapLibre garde le « padding » d'un déplacement : on le remet à zéro pour ne pas l'additionner au suivant
    m.setPadding({ top: 0, bottom: 0, left: 0, right: 0 })
    const room = latest.current.padding()
    if (coords.length === 1) { m.easeTo({ center: coords[0], zoom: maxZoom, bearing: bearing ?? m.getBearing(), pitch: latest.current.is3d ? 58 : 0, offset: [(room.left - room.right) / 2, (room.top - room.bottom) / 2], duration: 900 }); return }
    const b = coords.reduce((acc, c) => acc.extend(c), new maplibregl.LngLatBounds(coords[0], coords[0]))
    const cam = m.cameraForBounds(b, { padding: room, bearing: bearing ?? m.getBearing(), maxZoom })
    // un itinéraire se lit à plat : le relief fausserait le cadrage
    if (cam) m.easeTo({ ...cam, pitch: latest.current.is3d && !flat ? 58 : 0, duration: 1100 })
  }

  const overview = () => {
    const d = latest.current.domain
    if (d) fit(d.boundary?.polygon ?? d.lifts.flatMap((l) => l.coords).concat(d.pistes.flatMap((p) => [...p.segments.flat(), ...p.areas.flat()])), 190, 14)
  }
  useEffect(() => {
    if (ready && domain) overview()
  }, [ready, domain])

  useEffect(() => {
    if (ready && !domain) map.current?.easeTo({ center: props.station.center, zoom: 12.4, duration: 500 })
  }, [ready, props.station.id, domain])

  useEffect(() => {
    if (!map.current) return
    const placed = props.markers.map((mk) => new maplibregl.Marker({ color: mk.color }).setLngLat(mk.point).addTo(map.current!))
    return () => placed.forEach((mk) => mk.remove())
  }, [JSON.stringify(props.markers)])

  useImperativeHandle(ref, () => ({
    focus(item: Piste | Lift | Poi) {
      if ('category' in item) fit([item.coords], undefined, 16)
      else fit(item.kind === 'lift' ? item.coords : [...item.segments.flat(), ...item.areas.flat()])
    },
    overview,
    north: () => map.current!.easeTo({ bearing: 0, duration: 500 }),
    cursor(p: LngLat | null) {
      if (map.current?.getSource('cursor')) src('cursor').setData(p ? fc([point(p, {})]) : empty)
    },
    stopFlyover,
    setLocation(p: LngLat | null) { if (map.current?.getSource('user')) src('user').setData(p ? fc([point(p, {})]) : empty) },
    setRoute(parts) {
      const usable = parts?.filter((p) => p.coords.length > 1) ?? []
      if (map.current?.getSource('route')) src('route').setData(fc(usable.map((p) => line(p.coords, { walk: p.walk }))))
      if (usable.length) fit(usable.flatMap((p) => p.coords), 0, 16, true)
    },
    flyover(coords: LngLat[], done: () => void) {
      stopFlyover()
      flyDone.current = done
      const m = map.current!
      const path = lineString(coords)
      const at = (d: number) => along(path, d, { units: 'meters' }).geometry.coordinates as LngLat
      let total = 0
      for (let i = 1; i < coords.length; i++) total += new maplibregl.LngLat(coords[i - 1][0], coords[i - 1][1]).distanceTo(new maplibregl.LngLat(coords[i][0], coords[i][1]))
      const duration = Math.min(40000, Math.max(9000, total * 12))
      let t0 = 0
      let head = turfBearing(coords[0], at(Math.min(total, 200)))
      const frame = (t: number) => {
        t0 ||= t
        const k = Math.min(1, (t - t0) / duration)
        const d = k * total
        const here = at(d)
        if (d < total - 20) {
          const want = turfBearing(here, at(Math.min(total, d + 220)))
          head += ((((want - head) % 360) + 540) % 360 - 180) * 0.04
        }
        // le point suivi reste au milieu de la partie visible, au-dessus de la fiche
        const wide = innerWidth >= 1024
        m.jumpTo({ center: here, bearing: head, pitch: 66, zoom: 15, padding: { top: 60, left: 0, right: 0, bottom: wide ? 0 : innerHeight * 0.42 } })
        src('cursor').setData(fc([point(here, {})]))
        if (k < 1) raf.current = requestAnimationFrame(frame)
        else stopFlyover()
      }
      raf.current = requestAnimationFrame(frame)
    },
  }))

  // maplibre impose position:relative à son conteneur : on le place dans un parent absolu
  return (
    <div className="absolute inset-0">
      <div ref={box} className="h-full w-full" />
    </div>
  )
})
