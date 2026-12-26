import { useState } from 'react'
import { Smartphone } from 'lucide-react'

/** Téléphone = écran tactile dont le petit côté fait moins de 600 px. */
export const isPhone = () => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600

export function DeviceNotice({ onContinue }: { onContinue(): void }) {
  const [copied, setCopied] = useState(false)
  return (
    <div role="dialog" aria-modal="true" aria-label="Appareil conseillé" className="absolute inset-0 z-50 grid place-items-center bg-ardoise/80 p-6 backdrop-blur">
      <div className="verre max-w-sm rounded-2xl p-6 text-center">
        <Smartphone size={42} className="mx-auto text-glace" />
        <h2 className="chiffre mt-3 text-2xl">Mieux sur téléphone</h2>
        <p className="mt-2 text-sm text-slate-300">Slope UI est pensé pour les pistes : ouvrez-le sur votre smartphone pour vous localiser et vous guider.</p>
        <button onClick={() => void navigator.clipboard?.writeText(location.href).then(() => setCopied(true)).catch(() => undefined)} className="mt-4 min-h-12 w-full rounded-xl bg-glace font-semibold text-ardoise">{copied ? 'Lien copié' : 'Copier le lien'}</button>
        <button onClick={onContinue} className="mt-2 min-h-11 w-full text-sm text-slate-200">Continuer sur cet appareil</button>
      </div>
    </div>
  )
}
