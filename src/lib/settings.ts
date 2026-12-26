// Préférences de l'appareil.
export interface Settings {
  base: 'hiver' | 'satellite' | 'plan'
  level: 'verte' | 'bleue' | 'rouge' | 'noire'
  relief: boolean
  weather: boolean
  favorites: string[]
  station?: string
  deviceNoticeSeen: boolean
}
export const DEFAULTS: Settings = { base: 'hiver', level: 'rouge', relief: true, weather: true, favorites: [], deviceNoticeSeen: false }
const KEY = 'slope-ui:settings'

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return { ...DEFAULTS, ...saved, favorites: Array.isArray(saved.favorites) ? saved.favorites : [] }
  } catch { return DEFAULTS }
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* facultatif */ }
}
