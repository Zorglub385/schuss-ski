// Toute station ajoutée dans src/stations/ apparaît dans l'application, sans toucher au moteur.
import { parseStation, type Station } from './station'

export type { Station, LiftMeta } from './station'

const files = import.meta.glob('../stations/*.json', { eager: true, import: 'default' })

export const STATIONS: Station[] = Object.entries(files)
  .flatMap(([path, raw]) => {
    try { return [parseStation(raw)] } catch (error) { console.error(path, error); return [] }
  })
  .sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name, 'fr'))
