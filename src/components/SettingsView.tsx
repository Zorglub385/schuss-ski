import { useState, type ReactNode } from 'react'
import { ChevronRight, Download, ExternalLink, HelpCircle, Smartphone, Bug } from 'lucide-react'
import type { Settings } from '../lib/settings'
import { POI_GROUPS, type PoiGroup } from '../lib/poi'
import { isInstalled } from '../lib/install'
import { Dialog, PRIMARY, SECONDARY, Switch } from './Dialog'
import { Segmented } from './ui'

export const REPO = 'https://github.com/Zorglub385/schuss-ski'

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section><h3 className="mb-1.5 px-1 text-sm font-semibold text-doux">{title}</h3><div className="space-y-2 rounded-[1.125rem] bg-carte p-3.5">{children}</div></section>
)

export function PoiChips({ value, onChange }: { value: PoiGroup[]; onChange(v: PoiGroup[]): void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {POI_GROUPS.map((g) => {
        const on = value.includes(g.id)
        return (
          <button key={g.id} aria-pressed={on} onClick={() => onChange(on ? value.filter((v) => v !== g.id) : [...value, g.id])} className={`flex min-h-10 items-center gap-2 rounded-full border px-3 text-sm font-semibold ${on ? 'border-transparent bg-puce' : 'border-trait text-doux'}`}>
            <span className="size-2.5 rounded-full" style={{ background: on ? g.color : 'transparent', boxShadow: `0 0 0 1.5px ${g.color}` }} />{g.label}
          </button>
        )
      })}
    </div>
  )
}

interface Props {
  settings: Settings
  onChange(patch: Partial<Settings>): void
  storageSection: ReactNode
  onInstall(): void
  onReset(): void
  footer: ReactNode
}

export function SettingsView({ settings, onChange, storageSection, onInstall, onReset, footer }: Props) {
  const [resetting, setResetting] = useState(false)
  const link = (href: string, label: string, Icon: typeof Bug) => (
    <a href={href} target="_blank" rel="noreferrer" className="flex min-h-12 items-center gap-3"><Icon size={18} /><span className="flex-1">{label}</span><ExternalLink size={15} className="text-doux" /></a>
  )
  return (
    <div className="space-y-5 pb-2">
      {!isInstalled() && (
        <button onClick={onInstall} className="flex w-full items-center gap-3 rounded-2xl bg-accent/15 p-3 text-left">
          <Smartphone className="text-accent" /><span className="flex-1"><strong>Installer Schuss</strong><span className="block text-xs text-doux">Sur l’écran d’accueil, même sans réseau</span></span><ChevronRight size={18} />
        </button>
      )}
      <Section title="Affichage">
        <p className="text-sm">Apparence</p>
        <Segmented<Settings['theme']> label="Apparence" value={settings.theme} onChange={(theme) => onChange({ theme })} options={[['auto', 'Auto'], ['clair', 'Claire'], ['sombre', 'Sombre']]} />
        <p className="text-sm">Fond de carte</p>
        <Segmented<Settings['base']> label="Fond de carte" value={settings.base} onChange={(base) => onChange({ base })} options={[['hiver', 'Hiver'], ['satellite', 'Photo'], ['plan', 'Plan IGN']]} />
        <Switch label="Relief 3D" checked={settings.relief} onChange={(relief) => onChange({ relief })} />
        <Switch label="Météo" checked={settings.weather} onChange={(weather) => onChange({ weather })} />
        <Switch label="Grands textes" checked={settings.bigText} onChange={(bigText) => onChange({ bigText })} />
      </Section>
      <Section title="Sur la carte"><PoiChips value={settings.pois} onChange={(pois) => onChange({ pois })} /></Section>
      <Section title="Itinéraires">
        <p className="text-sm">Difficulté maximale</p>
        <Segmented<Settings['level']> label="Difficulté maximale" value={settings.level} onChange={(level) => onChange({ level })} options={[['verte', 'Verte'], ['bleue', 'Bleue'], ['rouge', 'Rouge'], ['noire', 'Noire']]} />
        <p className="text-sm">Mode habituel</p>
        <Segmented<Settings['travel']> label="Mode habituel" value={settings.travel} onChange={(travel) => onChange({ travel })} options={[['ski', 'À ski'], ['pied', 'À pied']]} />
      </Section>
      <Section title="Batterie">
        <Switch label="Économie de batterie" hint="Carte à plat, sans météo ni animations" checked={settings.eco} onChange={(eco) => onChange({ eco })} />
        <Switch label="Garder l’écran allumé" hint="Pratique pour suivre un itinéraire" checked={settings.keepAwake} onChange={(keepAwake) => onChange({ keepAwake })} />
      </Section>
      {storageSection}
      <Section title="Aide">
        {link(`${REPO}/issues/new?template=question.yml`, 'Poser une question', HelpCircle)}
        {link(`${REPO}/issues/new?template=station.yml`, 'Signaler une erreur sur une station', Bug)}
        {link(`${REPO}/issues/new?template=idee.yml`, 'Proposer une idée', Download)}
        <button onClick={() => setResetting(true)} className="min-h-11 w-full text-sm text-corail">Réinitialiser les réglages</button>
      </Section>
      <div className="space-y-1 text-xs text-doux">{footer}</div>
      {resetting && (
        <Dialog title="Réinitialiser les réglages ?" onClose={() => setResetting(false)}>
          <p className="text-sm text-doux">Vos favoris et préférences reviennent à zéro. Les stations téléchargées sont conservées.</p>
          <button onClick={() => { setResetting(false); onReset() }} className={`mt-4 ${PRIMARY}`}>Réinitialiser</button>
          <button onClick={() => setResetting(false)} className={`mt-2 ${SECONDARY}`}>Annuler</button>
        </Dialog>
      )}
    </div>
  )
}
