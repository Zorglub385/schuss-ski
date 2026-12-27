// Données préparées chaque semaine par le robot (public/data). Overpass ne sert qu'en secours.
import type { OsmData } from './overpass'

export async function fetchPrepared(stationId: string): Promise<OsmData | null> {
  try {
    const response = await fetch(`./data/${stationId}.json`, { cache: 'no-cache', signal: AbortSignal.timeout(30_000) })
    if (!response.ok) return null
    const data = await response.json()
    return Array.isArray(data?.elements) && data.elements.length ? data : null
  } catch { return null }
}
