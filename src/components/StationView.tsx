// La station d'un coup d'œil : météo, domaine, pistes et remontées.
import { useMemo, useState, type ReactNode } from 'react'
import { BarChart3, Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, Download, ExternalLink, Share2, Sun } from 'lucide-react'
import { DIFF_COLOR, liftColor, stats } from '../lib/analyze'
import { weatherLabel, type LiveWeather } from '../lib/live'
import type { Station } from '../lib/stations'
import type { Difficulty, Domain } from '../lib/types'
import { Balise, Segmented, fmt } from './ui'

const LEVELS: Difficulty[] = ['verte', 'bleue', 'rouge', 'noire']

function Sky({ code, size = 22 }: { code: number; size?: number }) {
  const Icon = code === 0 ? Sun : code <= 3 ? Cloud : code <= 48 ? CloudFog : code <= 57 ? CloudDrizzle : code <= 67 || (code >= 80 && code <= 82) ? CloudRain : code <= 86 ? CloudSnow : code >= 95 ? CloudLightning : Cloud
  return <Icon size={size} aria-label={weatherLabel(code)} />
}

interface Props {
  station: Station
  domain: Domain | null
  weather: LiveWeather | null
  offline: string
  offlineRunning: boolean
  onOffline(): void
  onCancelOffline(): void
  onShare(): void
  onAudit(): void
  onSelect(id: string): void
}

export function StationView({ station, domain, weather, offline, offlineRunning, onOffline, onCancelOffline, onShare, onAudit, onSelect }: Props) {
  const [list, setList] = useState<'pistes' | 'lifts'>('pistes')
  const info = useMemo(() => {
    if (!domain) return null
    const named = domain.pistes.filter((p) => p.named).sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true }))
    const profiles = [...domain.pistes, ...domain.lifts].flatMap((x) => x.profile ?? [])
    return {
      named,
      lifts: [...domain.lifts].sort((a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true })),
      km: stats(domain).km,
      top: profiles.length ? Math.max(...profiles.map((p) => p.top)) : null,
      bottom: profiles.length ? Math.min(...profiles.map((p) => p.bottom)) : null,
      count: Object.fromEntries(LEVELS.map((d) => [d, named.filter((p) => p.difficulty === d).length])) as Record<Difficulty, number>,
    }
  }, [domain])
  const mk = station.marketing
  const colored = info ? LEVELS.reduce((n, d) => n + info.count[d], 0) : 0
  const links = ([['bulletin', 'Ouvertures du jour'], ['webcams', 'Webcams'], ['observations', 'Neige sur place']] as const).filter(([k]) => station.links?.[k])
  const tile = (value: ReactNode, label: string) => (
    <div className="min-w-0 flex-1 px-1 text-center"><p className="chiffre whitespace-nowrap text-[1.35rem] leading-tight">{value}</p><p className="text-xs text-doux">{label}</p></div>
  )

  return (
    <div className="space-y-4">
      {station.closed && <p className="rounded-2xl bg-carte p-3 text-sm">{station.closed}</p>}

      {weather && (
        <section aria-label="Météo" className="overflow-hidden rounded-[1.375rem] bg-gradient-to-br from-[#0b2a55] to-[#1566a8] p-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="chiffre text-6xl leading-none">{Math.round(weather.temperature)}°</p>
              <p className="mt-1 font-semibold">{weatherLabel(weather.code)}</p>
              <p className="text-sm text-white/75">Ressenti {Math.round(weather.feelsLike)}°, vent {Math.round(weather.wind)} km/h, rafales {Math.round(weather.gusts)}</p>
            </div>
            <Sky code={weather.code} size={44} />
          </div>
          {!!weather.days?.length && (
            <ul className="mt-4 flex border-t border-white/20 pt-3 text-center">
              {weather.days.map((d, i) => (
                <li key={d.date} className="flex flex-1 flex-col items-center gap-1">
                  <span className="text-xs text-white/75">{i === 0 ? 'Auj.' : new Date(`${d.date}T12:00`).toLocaleDateString('fr-FR', { weekday: 'short' })}</span>
                  <Sky code={d.code} />
                  <span className="chiffre text-lg leading-none">{Math.round(d.max)}°<span className="ml-1 text-white/60">{Math.round(d.min)}°</span></span>
                  <span className={`text-xs ${d.snow > 0 ? 'font-semibold text-jaune' : 'text-white/50'}`}>{d.snow > 0 ? `${fmt(d.snow, d.snow < 1 ? 1 : 0)} cm` : '0 cm'}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-white/60">Prévision Open-Meteo vers {Math.round(station.weatherAltitude ?? 1800)} m, neige fraîche attendue par jour.</p>
        </section>
      )}

      {links.length > 0 && (
        <div className="sans-barre -mx-4 flex gap-2 overflow-x-auto px-4">
          {links.map(([k, label]) => <a key={k} href={station.links![k]} target="_blank" rel="noreferrer" className="flex min-h-11 shrink-0 items-center gap-2 rounded-full bg-carte px-4 text-sm font-semibold text-accent">{label}<ExternalLink size={14} /></a>)}
        </div>
      )}

      {info ? (
        <section className="rounded-[1.375rem] bg-carte p-4">
          <div className="flex divide-x divide-trait">
            {tile(fmt(info.km), 'km tracés')}
            {tile(info.lifts.length, 'remontées')}
            {info.top !== null && tile(<>{Math.round(info.bottom!)}<span className="text-doux">–</span>{Math.round(info.top)}</>, 'altitude (m)')}
          </div>
          {colored > 0 && (
            <>
              <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
                {LEVELS.map((d) => info.count[d] > 0 && <span key={d} style={{ flexGrow: info.count[d], background: d === 'noire' ? 'var(--texte)' : DIFF_COLOR[d] }} />)}
              </div>
              <ul className="mt-2 flex justify-between text-sm">
                {LEVELS.map((d) => <li key={d} className="flex items-center gap-1.5"><i className="size-2.5 rounded-full ring-1 ring-trait" style={{ background: d === 'noire' ? 'var(--texte)' : DIFF_COLOR[d] }} /><strong className="chiffre text-lg">{info.count[d]}</strong><span className="text-doux">{d}{info.count[d] > 1 ? 's' : ''}</span></li>)}
              </ul>
            </>
          )}
          {mk?.dayPass ? <p className="mt-3 border-t border-trait pt-3 text-sm text-doux">Forfait journée relevé : <strong className="text-texte">{fmt(mk.dayPass, 2)} €</strong></p> : null}
        </section>
      ) : <div className="h-28 animate-pulse rounded-[1.375rem] bg-carte" aria-label="Chargement de la station" />}

      <div className="grid grid-cols-3 gap-2">
        {([[Download, 'Hors ligne', onOffline, offlineRunning], [Share2, 'Partager', onShare, false], [BarChart3, 'En chiffres', onAudit, false]] as const).map(([Icon, label, action, off]) => (
          <button key={label} onClick={action} disabled={off} className="flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl bg-carte text-sm font-semibold text-accent disabled:opacity-50"><Icon size={20} />{label}</button>
        ))}
      </div>
      {offline && <p role="status" className="px-1 text-sm text-doux">{offline}</p>}
      {offlineRunning && <button onClick={onCancelOffline} className="min-h-10 w-full rounded-xl bg-puce text-sm font-semibold">Annuler</button>}

      {info && (
        <section className="space-y-2">
          <Segmented<'pistes' | 'lifts'> label="Liste" value={list} onChange={setList} options={[['pistes', `Pistes (${info.named.length})`], ['lifts', `Remontées (${info.lifts.length})`]]} />
          {list === 'pistes' ? [...LEVELS, 'inconnue' as const].map((d) => {
            const group = info.named.filter((p) => p.difficulty === d)
            return group.length > 0 && (
              <ul key={d} className="groupe">
                {group.map((p) => (
                  <li key={p.id}><button onClick={() => onSelect(p.id)} className="ligne flex min-h-14 w-full items-center gap-3 px-3.5 text-left">
                    <Balise difficulty={p.difficulty} size={22} />
                    <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
                    <span className="shrink-0 text-sm text-doux">{p.status === 'closed' ? 'fermée, ' : ''}{fmt(p.lengthM)} m</span>
                  </button></li>
                ))}
              </ul>
            )
          }) : (
            <ul className="groupe">
              {info.lifts.map((l) => (
                <li key={l.id}><button onClick={() => onSelect(l.id)} className="ligne flex min-h-14 w-full items-center gap-3 px-3.5 text-left">
                  <span className="h-5 w-1.5 shrink-0 rounded-full" style={{ background: liftColor(l, 'type') }} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{l.name}</span>
                  <span className="shrink-0 text-sm text-doux">{l.typeLabel}</span>
                </button></li>
              ))}
            </ul>
          )}
        </section>
      )}
      <p className="px-1 text-xs text-doux">Tracés OpenStreetMap, comptés sur les pistes nommées. L’ouverture du jour n’est pas connue : consultez le bulletin de la station.</p>
    </div>
  )
}
