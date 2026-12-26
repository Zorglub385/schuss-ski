// AuditSidebar : les « révélations »
import { useState } from 'react'
import { bottlenecks, stats, verdict, DIFF_COLOR } from '../lib/analyze'
import type { Station } from '../lib/stations'
import type { Difficulty, Domain } from '../lib/types'
import { Balise, Count, Segmented, fmt } from './ui'

type Tab = 'verite' | 'pentes' | 'neige' | 'remontees'

const Note = ({ children }: { children: React.ReactNode }) => <p className="text-sm leading-relaxed text-slate-400">{children}</p>

function Bar({ label, value, max, color, text }: { label: string; value: number; max: number; color: string; text: string }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <span className="text-slate-300">{label}</span>
        <span className="font-semibold">{text}</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.min(100, (value / Math.max(max, 1e-9)) * 100)}%`, background: color }} />
      </div>
    </div>
  )
}

export function Audit({ domain, station, noSnow, setNoSnow, onSelect }: { domain: Domain; station: Station; noSnow: boolean; setNoSnow(v: boolean): void; onSelect(id: string): void }) {
  const [tab, setTab] = useState<Tab>('verite')
  const s = stats(domain)
  const mk = station.marketing
  const gap = mk?.km ? ((s.km - mk.km) / mk.km) * 100 : null
  const flagged = domain.pistes.map((p) => ({ p, v: verdict(p) })).filter((x) => x.v && x.p.named)
  const count = (d: Difficulty) => domain.pistes.filter((p) => p.difficulty === d).length
  const taggedPct = s.km ? (s.taggedKm / s.km) * 100 : 0
  const jams = bottlenecks(domain)
  const byYear = domain.lifts.filter((l) => l.year).sort((a, b) => a.year! - b.year!)
  const unknownStatus = [...domain.pistes, ...domain.lifts].filter((x) => !x.status || x.status === 'unknown').length
  const closedStatus = [...domain.pistes, ...domain.lifts].filter((x) => x.status === 'closed' || x.status === 'temporary').length
  const openStatus = [...domain.pistes, ...domain.lifts].filter((x) => x.status === 'open').length

  return (
    <div className="space-y-5">
      <Segmented<Tab> label="Volet de l’audit" value={tab} onChange={setTab} options={[['verite', 'Vérité'], ['pentes', 'Pentes'], ['neige', 'Neige'], ['remontees', 'Remontées']]} />

      {tab === 'verite' && (
        <div className="space-y-5">
          <div>
            <p className={`chiffre text-7xl leading-none ${gap === null ? 'text-slate-400' : gap < -10 ? 'text-corail' : gap < -3 ? 'text-amber-300' : 'text-vert'}`}>
              {gap === null ? '—' : <>{gap > 0 ? '+' : ''}<Count to={gap} /> %</>}
            </p>
            <p className="mt-1 text-slate-300">entre les kilomètres tracés et les kilomètres annoncés</p>
          </div>
          {mk && <Bar label="Annoncés par la station" value={mk.km} max={Math.max(mk.km, s.km)} color="#64748B" text={`${fmt(mk.km)} km`} />}
          <Bar label="Mesurés sur les tracés" value={s.km} max={Math.max(mk?.km ?? 0, s.km)} color="#38BDF8" text={`${fmt(s.km, 1)} km`} />
          {mk?.dayPass && mk.km > 0 && s.km > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-white/7 p-3">
                <p className="chiffre text-3xl"><Count to={mk.dayPass / s.km} digits={2} /> €</p>
                <p className="text-sm text-slate-400">par km mesuré</p>
              </div>
              <div className="rounded-xl bg-white/7 p-3">
                <p className="chiffre text-3xl text-slate-400">{fmt(mk.dayPass / mk.km, 2)} €</p>
                <p className="text-sm text-slate-400">par km annoncé</p>
              </div>
            </div>
          ) : <Note>Tarif et kilomètres commerciaux non renseignés pour cette station.</Note>}
          {mk?.dayPassNote && <Note>{mk.dayPassNote}</Note>}
          <Note>Aucune moyenne nationale fiable n’a été trouvée : elle n’est donc pas affichée.</Note>
          <Note>
            La mesure additionne la longueur à plat de chaque tracé « piste de descente » d’OpenStreetMap, variantes et liaisons comprises. Un tracé manquant ou en double fausse le total : c’est un indice, pas une preuve.
          </Note>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <h3 className="mb-2 font-semibold">Qualité et fraîcheur des données</h3>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><strong className="chiffre text-2xl">{domain.pistes.length + domain.lifts.length}</strong><p className="text-slate-400">objets cartographiques analysés</p></div>
              <div><strong className="chiffre text-2xl">{domain.pois?.length ?? 0}</strong><p className="text-slate-400">services et points d’intérêt</p></div>
              <div><strong className="chiffre text-2xl">{openStatus}</strong><p className="text-slate-400">ouverts explicitement dans OSM</p></div>
              <div><strong className="chiffre text-2xl">{closedStatus}</strong><p className="text-slate-400">fermés / arrêt temporaire explicitement tagués</p></div>
              <div><strong className="chiffre text-2xl">{unknownStatus}</strong><p className="text-slate-400">statuts opérationnels inconnus</p></div>
            </div>
            <p className="mt-3 text-xs text-slate-400">Éléments abandonnés, désaffectés ou démolis écartés : {domain.excludedLifecycle ?? 0}. {domain.elevationAvailable ? 'Relief disponible pour calculer les profils.' : 'Relief indisponible : les altitudes et pentes ne sont pas affichées plutôt que d’être inventées.'}</p>
            <p className="mt-2 text-xs text-slate-500">Données cartographiques récupérées le {new Date(domain.fetchedAt).toLocaleString('fr-FR')}. Le statut OSM n’est pas un flux d’exploitation officiel en temps réel. Pour l’ouverture du jour, consultez le bulletin de la station.</p>
          </div>
        </div>
      )}

      {tab === 'pentes' && (
        <div className="space-y-4">
          <div className="space-y-2">
            {(['verte', 'bleue', 'rouge', 'noire'] as const).map((d) => (
              <Bar key={d} label={mk ? `Pistes ${d}s : ${count(d)} tracée${count(d) > 1 ? 's' : ''}, ${mk.pistes[d]} annoncées` : `Pistes ${d}s : ${count(d)} tracée${count(d) > 1 ? 's' : ''}`} value={count(d)} max={Math.max(...Object.values(mk?.pistes ?? { verte: 0, bleue: 0, rouge: 0, noire: 0 }), count(d))} color={d === 'noire' ? '#CBD5E1' : DIFF_COLOR[d]} text="" />
            ))}
          </div>
          <h3 className="chiffre pt-2 text-xl">Couleurs qui trompent</h3>
          {!flagged.length && <Note>Aucune piste nommée ne dépasse les seuils de l’application.</Note>}
          <ul className="space-y-2">
            {flagged.map(({ p, v }) => (
              <li key={p.id}>
                <button onClick={() => onSelect(p.id)} className="flex w-full items-center gap-3 rounded-xl bg-white/7 p-3 text-left">
                  <Balise difficulty={p.difficulty} />
                  <span className="min-w-0 flex-1">
                    <strong className="block truncate">{p.name}</strong>
                    <span className="text-sm text-slate-400">{v!.why}</span>
                  </span>
                  <span className={`text-sm font-semibold ${v!.tone === 'trap' ? 'text-corail' : 'text-vert'}`}>{v!.tone === 'trap' ? 'Piège' : 'Flatteuse'}</span>
                </button>
              </li>
            ))}
          </ul>
          <Note>Seuils propres à l’application : verte à partir de 25 % ou bleue à partir de 35 % signalée comme piège ; noire sous 40 % ou rouge sous 25 % jugée flatteuse. La pente est mesurée sur 60 m, avec un relief d’une précision d’environ 30 m : les murs très courts sont lissés.</Note>
        </div>
      )}

      {tab === 'neige' && (
        <div className="space-y-4">
          <label className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-white/7 px-4 py-3">
            <span>
              <strong className="block">Hiver sans canons</strong>
              <span className="text-sm text-slate-400">Masque les pistes marquées « neige de culture »</span>
            </span>
            <input type="checkbox" checked={noSnow} disabled={!s.snowKm} onChange={(e) => setNoSnow(e.target.checked)} className="size-6 accent-sky-400" />
          </label>
          {s.taggedKm ? (
            <>
              <Bar label="Kilométrage équipé, au minimum" value={s.snowKm} max={s.km} color="#38BDF8" text={`${fmt((s.snowKm / s.km) * 100)} %`} />
              <Note>OpenStreetMap ne renseigne la neige de culture que sur {fmt(taggedPct)} % des kilomètres. Le reste est inconnu, pas forcément sans canons.</Note>
            </>
          ) : (
            <Note>OpenStreetMap ne renseigne pas suffisamment les pistes équipées : l’interrupteur reste inactif plutôt que d’inventer. {mk?.snowGuns ? `La station annonce ${mk.snowGuns}.` : 'Aucune donnée de référence sur les enneigeurs n’est configurée.'}</Note>
          )}
          {s.lowPct === null ? <Note>Relief insuffisant : la part des pistes sous 1 600 m ne peut pas être calculée.</Note> : <>
            <Bar label="Part des tracés mesurés sous 1 600 m" value={s.lowPct} max={100} color="#F43F5E" text={`${fmt(s.lowPct)} %`} />
            <Note>Altitude exploitable sur {fmt(s.elevationKm, 1)} km de tracés, sur {fmt(s.km, 1)} km cartographiés.</Note>
          </>}
          {mk && <Note>Domaine annoncé de {fmt(mk.altMin)} à {fmt(mk.altMax)} m.</Note>}
        </div>
      )}

      {tab === 'remontees' && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2">
            {[
              [String(domain.lifts.length), 'appareils tracés'],
              [s.avgYear ? String(s.avgYear) : '?', `année moyenne (${s.dated} datés)`],
              [s.capacity ? fmt(s.capacity) : '?', `skieurs/h (${s.withCapacity} connus)`],
            ].map(([v, l]) => (
              <div key={l} className="rounded-xl bg-white/7 p-3">
                <p className="chiffre text-2xl">{v}</p>
                <p className="text-sm text-slate-400">{l}</p>
              </div>
            ))}
          </div>
          <h3 className="chiffre text-xl">Risques de bouchon</h3>
          {!jams.length && <Note>{s.withCapacity ? 'Aucun sommet au-delà du seuil avec les débits connus.' : 'Les débits ne sont pas renseignés dans OpenStreetMap : calcul impossible.'}</Note>}
          {jams.map((j) => (
            <button key={j.lifts[0].id} onClick={() => onSelect(j.lifts[0].id)} className="block w-full rounded-xl border border-corail/50 bg-corail/10 p-3 text-left">
              <strong>Arrivée {j.lifts.map((l) => l.name).join(' + ')}</strong>
              <span className="block text-sm text-slate-300">{fmt(j.inflow)} skieurs/h pour {j.exits} piste{j.exits > 1 ? 's' : ''} de dégagement</span>
            </button>
          ))}
          {jams.length > 0 && <Note>Repère simplifié : plus de 1 500 skieurs par heure et par piste au départ.</Note>}
          <h3 className="chiffre text-xl">Des plus anciennes aux plus récentes</h3>
          <ul className="divide-y divide-white/10">
            {byYear.map((l) => (
              <li key={l.id}>
                <button onClick={() => onSelect(l.id)} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
                  <span><strong>{l.name}</strong> <span className="text-sm text-slate-400">{l.typeLabel}</span></span>
                  <span className="chiffre text-lg">{l.year}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="border-t border-white/10 pt-3 text-sm">
        <h3 className="mb-1 font-semibold text-slate-300">Sources</h3>
        {station.sources?.map((x) => (
          <a key={x.url} href={x.url} target="_blank" rel="noreferrer" className="block py-1 text-glace">{x.label}</a>
        ))}
      </div>
    </div>
  )
}
