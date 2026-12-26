import type { Boundary } from './boundary'

export type LngLat = [number, number]
export type Difficulty = 'verte' | 'bleue' | 'rouge' | 'noire' | 'inconnue'
export type OperationalStatus = 'open' | 'closed' | 'temporary' | 'planned' | 'abandoned' | 'disused' | 'unknown'
export type PoiCategory = 'restaurant' | 'toilets' | 'parking' | 'lift_station' | 'first_aid' | 'shelter' | 'shop' | 'ski_rental' | 'information' | 'accommodation' | 'water' | 'picnic' | 'transport' | 'viewpoint' | 'other'

export interface Sample {
  d: number
  z: number
  slope: number
  p: LngLat
}

export interface Profile {
  samples: Sample[]
  length: number
  top: number
  bottom: number
  drop: number
  avgSlope: number
  maxSlope: number
  maxAt: number
  bearing: number
}

export interface Piste {
  id: string
  kind: 'piste'
  name: string
  named: boolean
  ref?: string
  difficulty: Difficulty
  status: OperationalStatus
  statusSource?: string
  segments: LngLat[][]
  areas: LngLat[][]
  lengthM: number
  profile: Profile | null
  segSamples: Sample[][]
  snow: boolean | null
  grooming?: string
  lit?: string
  below1600: number
  osm: number[]
}

export interface Lift {
  id: string
  kind: 'lift'
  name: string
  type: string
  typeLabel: string
  status: OperationalStatus
  statusSource?: string
  coords: LngLat[]
  profile: Profile | null
  lengthM: number
  capacity?: number
  occupancy?: number
  durationMin?: number
  detachable: boolean | null
  year?: number
  yearSource?: string
  code?: string
  sector?: string
  osm: number[]
}

export interface Poi {
  id: string
  name: string
  category: PoiCategory
  categoryLabel: string
  coords: LngLat
  tags: Record<string, string>
  openingHours?: string
  wheelchair?: string
  phone?: string
  website?: string
  osm: number
}

export interface Domain {
  boundary?: Boundary | null
  pistes: Piste[]
  lifts: Lift[]
  pois: Poi[]
  fetchedAt: number
  elevationAvailable: boolean
  excludedLifecycle?: number
}
