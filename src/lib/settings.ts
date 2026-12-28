// Préférences de l'appareil.
import { DEFAULT_POIS, type PoiGroup } from './poi'

export interface Settings {
  base: 'hiver' | 'satellite' | 'plan'
  level: 'verte' | 'bleue' | 'rouge' | 'noire'
  travel: 'ski' | 'pied'
  relief: boolean
  weather: boolean
  pois: PoiGroup[]
  bigText: boolean
  theme: 'auto' | 'clair' | 'sombre'
  eco: boolean // économie de batterie : carte à plat, sans météo ni animations
  keepAwake: boolean
  favorites: string[]
  station?: string
  welcomeSeen: boolean
  installDismissedAt: number
}
export const DEFAULTS: Settings = { base: 'hiver', level: 'rouge', travel: 'ski', relief: true, weather: true, pois: DEFAULT_POIS, bigText: false, theme: 'auto', eco: false, keepAwake: false, favorites: [], welcomeSeen: false, installDismissedAt: 0 }
const KEY = 'schuss:settings'

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return { ...DEFAULTS, ...saved, favorites: Array.isArray(saved.favorites) ? saved.favorites : [], pois: Array.isArray(saved.pois) ? saved.pois : DEFAULT_POIS }
  } catch { return DEFAULTS }
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* facultatif */ }
}
export function clearSettings() {
  try { localStorage.removeItem(KEY) } catch { /* facultatif */ }
}
