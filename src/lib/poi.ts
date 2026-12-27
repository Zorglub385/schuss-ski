// Les points d'intérêt, regroupés en cinq familles que l'on affiche ou masque.
import type { PoiCategory } from './types'

export type PoiGroup = 'secours' | 'toilettes' | 'manger' | 'parking' | 'autres'
export const POI_GROUPS: { id: PoiGroup; label: string; color: string }[] = [
  { id: 'secours', label: 'Secours', color: '#EF4444' },
  { id: 'toilettes', label: 'Toilettes et eau', color: '#38BDF8' },
  { id: 'manger', label: 'Manger', color: '#F97316' },
  { id: 'parking', label: 'Parkings et navettes', color: '#A78BFA' },
  { id: 'autres', label: 'Autres', color: '#22C55E' },
]
export const DEFAULT_POIS: PoiGroup[] = ['secours', 'toilettes', 'manger']

export function poiGroup(category: PoiCategory): PoiGroup {
  if (category === 'first_aid') return 'secours'
  if (category === 'toilets' || category === 'water') return 'toilettes'
  if (category === 'restaurant' || category === 'picnic') return 'manger'
  if (category === 'parking' || category === 'transport') return 'parking'
  return 'autres'
}
