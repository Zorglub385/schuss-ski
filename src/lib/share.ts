// Liens partageables : station, point, position d'un ami ou itinéraire.
import type { LngLat } from './types'

export interface SharedPlace { point: LngLat; name: string }
export interface SharedLink { station?: string; pin?: SharedPlace; from?: SharedPlace; to?: SharedPlace }

const encode = (p: SharedPlace) => `${p.point[1].toFixed(5)},${p.point[0].toFixed(5)},${p.name.slice(0, 60)}`
function decode(value: string | null): SharedPlace | undefined {
  if (!value) return undefined
  const [lat, lon, ...name] = value.split(',')
  const y = Number(lat), x = Number(lon)
  if (!lat || !lon || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 180 || Math.abs(y) > 90) return undefined
  return { point: [x, y], name: name.join(',').slice(0, 60) || 'Point partagé' }
}

export function buildLink(base: string, link: SharedLink): string {
  const q = new URLSearchParams()
  if (link.station) q.set('s', link.station)
  if (link.pin) q.set('p', encode(link.pin))
  if (link.from) q.set('de', encode(link.from))
  if (link.to) q.set('a', encode(link.to))
  return `${base.split(/[?#]/)[0]}?${q}`
}

export function parseLink(search: string): SharedLink {
  const q = new URLSearchParams(search)
  const station = q.get('s') ?? undefined
  return { station: station && /^[a-z0-9-]+$/.test(station) ? station : undefined, pin: decode(q.get('p')), from: decode(q.get('de')), to: decode(q.get('a')) }
}

/** Menu de partage du téléphone, sinon copie dans le presse-papiers. Renvoie le message à afficher. */
export async function shareLink(url: string, title: string): Promise<string> {
  if (navigator.share) {
    try { await navigator.share({ title, url }); return '' } catch (e) { if ((e as Error).name === 'AbortError') return '' }
  }
  try { await navigator.clipboard.writeText(url); return 'Lien copié.' } catch { return `Copiez ce lien : ${url}` }
}
