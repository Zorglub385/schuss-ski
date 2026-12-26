import { readMeta, saveMeta } from './overpass'
import type { LngLat } from './types'

export interface LiveWeather {
  temperature: number
  feelsLike: number
  wind: number
  gusts: number
  snowfall: number
  precipitation: number
  code: number
  observedAt: string
  fetchedAt: number
}

export async function fetchLiveWeather(stationId: string, center: LngLat, altitude: number): Promise<LiveWeather> {
  const params = new URLSearchParams({
    latitude: String(center[1]),
    longitude: String(center[0]),
    elevation: String(altitude),
    current: 'temperature_2m,apparent_temperature,precipitation,snowfall,weather_code,wind_speed_10m,wind_gusts_10m',
    timezone: 'Europe/Paris',
  })
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: AbortSignal.timeout(12000) })
    if (!r.ok) throw new Error(`Météo indisponible (${r.status})`)
    const j = await r.json()
    const c = j.current
    const required = ['temperature_2m', 'apparent_temperature', 'wind_speed_10m', 'wind_gusts_10m', 'snowfall', 'precipitation', 'weather_code']
    if (!c || required.some((key) => !Number.isFinite(c[key]))) throw new Error('Réponse météo incomplète')
    const value: LiveWeather = {
      temperature: c.temperature_2m,
      feelsLike: c.apparent_temperature,
      wind: c.wind_speed_10m,
      gusts: c.wind_gusts_10m,
      snowfall: c.snowfall,
      precipitation: c.precipitation,
      code: c.weather_code,
      observedAt: c.time,
      fetchedAt: Date.now(),
    }
    await saveMeta(`weather:${stationId}`, value)
    return value
  } catch (error) {
    const cached = await readMeta<LiveWeather>(`weather:${stationId}`)
    const cachedValues = cached ? [cached.temperature, cached.feelsLike, cached.wind, cached.gusts, cached.snowfall, cached.precipitation, cached.code, cached.fetchedAt] : []
    if (cached && cachedValues.every(Number.isFinite)) return cached
    throw error
  }
}

export const weatherLabel = (code: number) => {
  if (code === 0) return 'Ciel dégagé'
  if ([1, 2, 3].includes(code)) return 'Nuageux'
  if ([45, 48].includes(code)) return 'Brouillard'
  if ([51, 53, 55, 56, 57].includes(code)) return 'Bruine'
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'Pluie'
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'Neige'
  if ([95, 96, 99].includes(code)) return 'Orage'
  return 'Conditions variables'
}
