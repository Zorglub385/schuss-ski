import { useState } from 'react'
import { Copy, Download, Mail, MessageCircle, MessageSquare, Phone, PlusSquare, Route, Share, Smartphone, WifiOff, LocateFixed } from 'lucide-react'
import type { LngLat } from '../lib/types'
import { isIos, promptInstall, useCanPrompt } from '../lib/install'
import { Dialog, PRIMARY, SECONDARY } from './Dialog'

/** Téléphone = écran tactile dont le petit côté fait moins de 600 px. */
export const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600

const useCopy = () => {
  const [state, setState] = useState<'' | 'ok' | 'ko'>('')
  const copy = (text: string) => void (navigator.clipboard?.writeText(text) ?? Promise.reject()).then(() => setState('ok'), () => setState('ko'))
  return [state, copy] as const
}

export function GpsAsk({ onCancel, onContinue }: { onCancel(): void; onContinue(): void }) {
  return (
    <Dialog title="Accéder à votre position ?" onClose={onCancel}>
      <p className="text-sm text-slate-300">Schuss s’en sert pour vous placer sur la carte et calculer vos itinéraires. Elle reste sur votre téléphone, sauf si vous la partagez. Votre appareil va ensuite vous demander de confirmer.</p>
      <button onClick={onContinue} className={`mt-4 ${PRIMARY}`}><LocateFixed size={18} /> Continuer</button>
      <button onClick={onCancel} className={`mt-2 ${SECONDARY}`}>Annuler</button>
    </Dialog>
  )
}

export function ShareDialog({ url, title, onClose }: { url: string; title: string; onClose(): void }) {
  const [copied, copy] = useCopy()
  const text = encodeURIComponent(`${title} : ${url}`)
  const targets = [
    { label: 'WhatsApp', icon: MessageCircle, href: `https://wa.me/?text=${text}` },
    { label: 'SMS', icon: MessageSquare, href: `sms:${isIos() ? '&' : '?'}body=${text}` },
    { label: 'E-mail', icon: Mail, href: `mailto:?subject=${encodeURIComponent(title)}&body=${text}` },
  ]
  return (
    <Dialog title="Partager" onClose={onClose}>
      <p className="mb-3 truncate text-sm text-slate-300">{title}</p>
      <div className="grid grid-cols-3 gap-2">
        {targets.map(({ label, icon: Icon, href }) => (
          <a key={label} href={href} target="_blank" rel="noreferrer" onClick={onClose} className="flex min-h-20 flex-col items-center justify-center gap-1.5 rounded-2xl bg-white/10 text-sm font-semibold"><Icon size={22} />{label}</a>
        ))}
      </div>
      <button onClick={() => copy(url)} className={`mt-2 ${PRIMARY}`}><Copy size={18} /> {copied === 'ok' ? 'Lien copié' : 'Copier le lien'}</button>
      {copied === 'ko' && <p className="mt-2 break-all text-sm text-slate-300 select-all">{url}</p>}
    </Dialog>
  )
}

export function SosDialog({ position, station, onLocate, onClose }: { position: LngLat | null; station: string; onLocate(): void; onClose(): void }) {
  const [copied, copy] = useCopy()
  const coords = position ? `${position[1].toFixed(5)}, ${position[0].toFixed(5)}` : ''
  return (
    <Dialog title="Urgence" onClose={onClose}>
      <a href="tel:112" className="flex min-h-16 items-center justify-center gap-3 rounded-2xl bg-corail text-xl font-bold text-white"><Phone /> Appeler le 112</a>
      <div className="mt-3 rounded-2xl bg-white/8 p-4 text-center">
        <p className="text-sm text-slate-400">Votre position · {station}</p>
        {position
          ? <p className="chiffre mt-1 text-2xl select-all">{coords}</p>
          : <button onClick={onLocate} className="mt-2 min-h-11 w-full rounded-xl bg-white/10 font-semibold">Afficher ma position</button>}
      </div>
      {position && <button onClick={() => copy(`Urgence à ${station}. Position : ${coords} https://maps.google.com/?q=${position[1]},${position[0]}`)} className={`mt-2 ${SECONDARY}`}><Copy size={18} /> {copied === 'ok' ? 'Copié' : 'Copier ma position'}</button>}
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-slate-300">
        <li>Protégez : plantez des skis en croix en amont.</li>
        <li>Alertez : donnez la piste, la position et l’état du blessé.</li>
        <li>Restez sur place et ne raccrochez pas en premier.</li>
      </ol>
    </Dialog>
  )
}

export function InstallDialog({ onClose }: { onClose(): void }) {
  const canPrompt = useCanPrompt()
  const steps = isIos()
    ? [{ icon: Share, text: 'Dans Safari, touchez le bouton Partager.' }, { icon: PlusSquare, text: 'Choisissez « Sur l’écran d’accueil ».' }, { icon: Smartphone, text: 'Touchez « Ajouter » : Schuss apparaît comme une application.' }]
    : [{ icon: Download, text: 'Ouvrez le menu de votre navigateur.' }, { icon: PlusSquare, text: 'Choisissez « Installer l’application » ou « Ajouter à l’écran d’accueil ».' }]
  return (
    <Dialog title="Installer Schuss" onClose={onClose}>
      <p className="text-sm text-slate-300">Plein écran, sur l’écran d’accueil, et utilisable sans réseau. Gratuit, sans store ni compte.</p>
      {canPrompt ? <button onClick={() => void promptInstall().then(onClose)} className={`mt-4 ${PRIMARY}`}><Download size={18} /> Installer</button> : (
        <ol className="mt-4 space-y-3">
          {steps.map(({ icon: Icon, text }) => <li key={text} className="flex items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-glace/20 text-glace"><Icon size={20} /></span><span className="text-sm">{text}</span></li>)}
        </ol>
      )}
    </Dialog>
  )
}

export function Welcome({ onStation, onClose }: { onStation(): void; onClose(): void }) {
  const phone = isPhone()
  const [copied, copy] = useCopy()
  const points = [
    { icon: Route, title: 'Allez n’importe où', text: 'Touchez la carte, puis « Y aller ». Schuss dit quand déchausser.' },
    { icon: Share, title: 'Retrouvez vos amis', text: 'Envoyez un point ou votre position par lien.' },
    { icon: WifiOff, title: 'Sans réseau', text: 'Téléchargez votre station avant de monter.' },
  ]
  return (
    <Dialog title="Bienvenue sur Schuss" onClose={onClose}>
      <ul className="space-y-3">
        {points.map(({ icon: Icon, title, text }) => <li key={title} className="flex gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-glace/20 text-glace"><Icon size={20} /></span><span><strong>{title}</strong><span className="block text-sm text-slate-300">{text}</span></span></li>)}
      </ul>
      {!phone && <p className="mt-4 rounded-2xl bg-white/8 p-3 text-sm text-slate-300">Schuss est pensé pour le téléphone. <button onClick={() => copy(location.href)} className="font-semibold text-glace">{copied === 'ok' ? 'Lien copié' : 'Copier le lien'}</button> pour l’ouvrir sur le vôtre.</p>}
      <button onClick={onStation} className={`mt-4 ${PRIMARY}`}>Choisir ma station</button>
      <button onClick={onClose} className={`mt-2 ${SECONDARY}`}>Voir la carte</button>
    </Dialog>
  )
}
