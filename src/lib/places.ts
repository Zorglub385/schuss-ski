// Lieux de départ et d'arrivée : n'importe quel point, ou une piste, une remontée, un service.
import { normalize } from './analyze'
import { pisteEntries } from './skiroute'
import type { Domain, Lift, LngLat, Piste, Poi } from './types'

export interface Place { name: string; point: LngLat; id?: string; me?: boolean }

export const pinPoi = (point: LngLat, name = 'Point sur la carte'): Poi => ({ id: 'pin', name, category: 'other', categoryLabel: `${point[1].toFixed(5)}, ${point[0].toFixed(5)}`, coords: point, tags: {}, osm: 0 })

export function findItem(domain: Domain | null, id: string): Piste | Lift | Poi | undefined {
  return domain?.pistes.find((p) => p.id === id) ?? domain?.lifts.find((l) => l.id === id) ?? domain?.pois?.find((p) => p.id === id)
}

/** Une remontée se prend en bas ; on en repart en haut quand on choisit « Partir d'ici ». */
export function placeOf(item: Piste | Lift | Poi, liftTop = false): Place | null {
  if ('category' in item) return { name: item.name, point: item.coords, id: item.id === 'pin' ? undefined : item.id }
  if (item.kind === 'lift') {
    return liftTop ? { name: `Sommet de ${item.name}`, point: item.coords[item.coords.length - 1] } : { name: item.name, point: item.coords[0], id: item.id }
  }
  const point = pisteEntries(item)[0] ?? item.areas[0]?.[0]
  return point ? { name: item.name, point, id: item.id } : null
}

export function searchPlaces(domain: Domain | null, query: string, limit = 12): (Piste | Lift | Poi)[] {
  if (!domain) return []
  const k = normalize(query)
  const all: (Piste | Lift | Poi)[] = [...domain.pistes.filter((p) => p.named), ...domain.lifts, ...(domain.pois ?? [])]
  return all
    .filter((x) => !k || normalize(x.name).includes(k) || ('category' in x && normalize(x.categoryLabel).includes(k)))
    .slice(0, limit)
}
