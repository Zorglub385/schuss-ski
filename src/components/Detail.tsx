import { ExternalLink, Play, Square } from 'lucide-react'
import { links, servingLifts, verdict, SLOPE_STEPS } from '../lib/analyze'
import type { Domain, Lift, LngLat, Piste } from '../lib/types'
import { ProfileChart } from './Profile'
import { Balise, fmt } from './ui'

const orient = (b: number) => ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-ouest', 'ouest', 'nord-ouest'][Math.round(b / 45) % 8]
const unknown = <span className="text-slate-500">non renseigné</span>

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="divide-y divide-white/10">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-baseline justify-between gap-4 py-2.5">
          <dt className="text-slate-400">{k}</dt>
          <dd className="text-right font-semibold">{v ?? unknown}</dd>
        </div>
      ))}
    </dl>
  )
}

function Big({ items }: { items: [string, string, string][] }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map(([v, unit, label]) => (
        <div key={label} className="rounded-xl bg-white/7 p-3">
          <p className="chiffre text-3xl leading-none">
            {v}
            <span className="ml-0.5 text-base text-slate-400">{unit}</span>
          </p>
          <p className="mt-1 text-sm text-slate-400">{label}</p>
        </div>
      ))}
    </div>
  )
}

function Chips({ title, items, onSelect }: { title: string; items: (Piste | Lift)[]; onSelect(id: string): void }) {
  if (!items.length) return null
  return (
    <div>
      <h3 className="mb-2 font-semibold text-slate-300">{title}</h3>
      <div className="flex flex-wrap gap-2">
        {items.map((it) => (
          <button key={it.id} onClick={() => onSelect(it.id)} className="flex min-h-10 items-center gap-2 rounded-full bg-white/10 px-3 text-sm font-semibold">
            {it.kind === 'piste' && <Balise difficulty={it.difficulty} size={16} />}
            {it.name}
          </button>
        ))}
      </div>
    </div>
  )
}

const Osm = ({ ids }: { ids: number[] }) => (
  <a className="inline-flex items-center gap-1.5 text-sm text-glace" href={`https://www.openstreetmap.org/way/${ids[0]}`} target="_blank" rel="noreferrer">
    Voir ou corriger sur OpenStreetMap <ExternalLink size={14} />
  </a>
)

interface P<T> {
  item: T
  domain: Domain
  onSelect(id: string): void
  onCursor(p: LngLat | null): void
}

export function PisteDetail({ item: p, domain, onSelect, onCursor, flying, onFly }: P<Piste> & { flying: boolean; onFly(): void }) {
  const pr = p.profile
  const v = verdict(p)
  const measuredLength = p.segSamples.reduce((sum, samples) => sum + (samples.length > 1 ? samples[samples.length - 1].d : 0), 0)
  return (
    <div className="space-y-4">
      <p className={`rounded-lg px-3 py-2 text-sm ${p.status === 'closed' || p.status === 'abandoned' || p.status === 'disused' ? 'bg-slate-500/15 text-slate-300' : p.status === 'temporary' ? 'bg-amber-400/15 text-amber-200' : p.status === 'open' ? 'bg-emerald-400/10 text-emerald-200' : 'bg-white/5 text-slate-400'}`}>{p.status === 'open' ? 'Statut OSM : ouverte' : p.status === 'closed' ? 'Statut OSM : fermée' : p.status === 'temporary' ? 'Statut OSM : arrêt temporaire' : 'Statut OSM : non renseigné (ne signifie pas ouverte)'}</p>
      {v && (
        <p className={`rounded-xl border p-3 ${v.tone === 'trap' ? 'border-corail bg-corail/15' : 'border-vert bg-vert/15'}`}>
          <strong className="block">{v.label}</strong>
          {v.why}, d’après le relief.
        </p>
      )}
      {pr && (
        <>
          <Big
            items={[
              [fmt(p.lengthM / 1000, 2), 'km', 'tous tronçons'],
              [fmt(pr.avgSlope), '%', 'pente moyenne'],
              [fmt(pr.maxSlope), '%', 'pente max'],
            ]}
          />
          <ProfileChart key={p.id} profile={pr} onCursor={onCursor} />
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-400">
            {SLOPE_STEPS.map((s) => (
              <span key={s.label} className="flex items-center gap-1.5">
                <i className="size-2.5 rounded-full ring-1 ring-white/40" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
          <button onClick={onFly} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-glace font-semibold text-ardoise">
            {flying ? <Square size={18} /> : <Play size={18} />}
            {flying ? 'Arrêter le survol' : 'Survoler la descente en 3D'}
          </button>
          <Facts
            rows={[
              ['Statut OSM', p.status === 'open' ? 'Ouverte (OSM)' : p.status === 'closed' ? 'Fermée (OSM)' : p.status === 'temporary' ? 'Arrêt temporaire' : 'Non renseigné'],
              ['Couleur officielle', p.difficulty === 'inconnue' ? null : p.difficulty],
              ['Dénivelé', `${fmt(pr.drop)} m`],
              ['Altitudes', `${fmt(pr.top)} à ${fmt(pr.bottom)} m`],
              ['Descente principale', `${fmt(pr.length)} m`],
              ['Passage le plus raide', `à ${fmt(pr.maxAt)} m du départ (pointillés jaunes)`],
              ['Direction générale', `vers le ${orient(pr.bearing)}`],
              ['Part mesurée sous 1 600 m', measuredLength > 0 ? `${fmt((p.below1600 / measuredLength) * 100)} %` : null],
              ['Neige de culture', p.snow === null ? null : p.snow ? 'oui' : 'non'],
              ['Damage', p.grooming ?? null],
              ['Éclairage', p.lit ? (p.lit === 'no' ? 'non' : 'oui') : null],
              ['Numéro', p.ref ?? null],
            ]}
          />
        </>
      )}
      <Chips title="Pour y monter" items={servingLifts(domain, p)} onSelect={onSelect} />
      <Osm ids={p.osm} />
    </div>
  )
}

export function LiftDetail({ item: l, domain, onSelect, onCursor }: P<Lift>) {
  const pr = l.profile
  const { from, to } = links(domain, l)
  const speed = l.durationMin ? l.lengthM / (l.durationMin * 60) : null
  return (
    <div className="space-y-4">
      <p className={`rounded-lg px-3 py-2 text-sm ${l.status === 'closed' || l.status === 'abandoned' || l.status === 'disused' ? 'bg-slate-500/15 text-slate-300' : l.status === 'temporary' ? 'bg-amber-400/15 text-amber-200' : l.status === 'open' ? 'bg-emerald-400/10 text-emerald-200' : 'bg-white/5 text-slate-400'}`}>{l.status === 'open' ? 'Statut OSM : en service' : l.status === 'closed' ? 'Statut OSM : fermé' : l.status === 'temporary' ? 'Statut OSM : arrêt temporaire' : 'Statut OSM : non renseigné (ne signifie pas en service)'}</p>
      <Big
        items={[
          [l.year ? String(l.year) : '?', '', 'mise en service'],
          [l.capacity ? fmt(l.capacity) : '?', '/h', 'débit'],
          [pr ? fmt(pr.drop) : '?', 'm', 'dénivelé'],
        ]}
      />
      {pr && <ProfileChart key={l.id} profile={pr} flat onCursor={onCursor} />}
      {pr && <p className="-mt-2 text-xs text-slate-500">Profil du terrain sous la ligne.</p>}
      <Facts
        rows={[
          ['Statut OSM', l.status === 'open' ? 'En service (OSM)' : l.status === 'closed' ? 'Fermée (OSM)' : l.status === 'temporary' ? 'Arrêt temporaire' : 'Non renseigné'],
          ['Appareil', l.typeLabel],
          ['Modèle', l.code ?? null],
          ['Pinces', l.detachable === null ? null : l.detachable ? 'débrayables' : 'fixes'],
          ['Places', l.occupancy ?? null],
          ['Longueur au sol', `${fmt(l.lengthM)} m`],
          ['Altitudes', pr ? `${fmt(pr.samples[0].z)} à ${fmt(pr.samples[pr.samples.length - 1].z)} m` : null],
          ['Pente moyenne', pr ? `${fmt(pr.avgSlope)} %` : null],
          ['Temps de montée', l.durationMin ? `${fmt(l.durationMin, 1)} min` : null],
          ['Vitesse moyenne', speed ? `${fmt(speed, 1)} m/s` : null],
          ['Secteur', l.sector ?? null],
          ['Source de l’année', l.yearSource ?? null],
        ]}
      />
      <Chips title="Pistes au sommet" items={from} onSelect={onSelect} />
      <Chips title="Pistes qui ramènent au départ" items={to} onSelect={onSelect} />
      <Osm ids={l.osm} />
    </div>
  )
}
