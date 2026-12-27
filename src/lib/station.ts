// Format d'un fichier de station (src/stations/*.json). Seuls id, name et bbox sont obligatoires.
import { DEFAULT_BOUNDARY, type BoundaryConfig } from './boundary'
import { isValidBounds } from './geo'
import type { LngLat } from './types'

export interface LiftMeta {
  match: string[] // noms OSM normalisés
  code: string
  year: number
  sector: string
  lowStart?: boolean // télécabine partant de la ville
}

export interface Station {
  id: string
  name: string
  country: 'FR' | 'AD' | 'ES'
  expected?: { pistes?: number; lifts?: number } // chiffres officiels, pour le robot de contrôle
  references?: string[] // noms OpenSkiMap à additionner, quand une station réunit plusieurs domaines
  closed?: string // station fermée : message affiché à l’utilisateur
  linkedWith?: string[] // stations reliées : partager les mêmes pistes est normal
  nordic?: boolean // station de ski de fond : les pistes nordiques sont affichées
  clusterGapMeters?: number // écart maximal entre secteurs d'une même station
  bbox: [number, number, number, number] // zone de recherche du cœur : sud, ouest, nord, est
  center: LngLat
  verified: boolean // le contour a été contrôlé avec les données réelles
  boundary: BoundaryConfig
  weatherAltitude?: number
  links?: { bulletin?: string; webcams?: string; observations?: string }
  marketing?: {
    km: number
    pistes: { verte: number; bleue: number; rouge: number; noire: number }
    dayPass: number
    dayPassNote: string
    altMin: number
    altMax: number
    snowGuns: string
  }
  lifts?: LiftMeta[]
  sources?: { label: string; url: string }[]
}

export function parseStation(raw: unknown): Station {
  const s = raw as Partial<Station>
  if (!s || typeof s.id !== 'string' || !/^[a-z0-9-]+$/.test(s.id)) throw new Error('Station : « id » manquant ou invalide (minuscules, chiffres, tirets).')
  if (typeof s.name !== 'string' || !s.name) throw new Error(`Station ${s.id} : « name » manquant.`)
  if (!s.bbox || !isValidBounds(s.bbox)) throw new Error(`Station ${s.id} : « bbox » invalide, attendu [sud, ouest, nord, est].`)
  const [south, west, north, east] = s.bbox
  return { ...s, country: s.country ?? 'FR', center: s.center ?? [(west + east) / 2, (south + north) / 2], verified: s.verified === true, boundary: { ...DEFAULT_BOUNDARY, ...s.boundary } } as Station
}
