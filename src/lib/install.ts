// Installation de la PWA : bouton natif sur Android et ordinateur, mode d'emploi sur iPhone.
import { useSyncExternalStore } from 'react'

interface InstallEvent extends Event { prompt(): Promise<unknown> }
let deferred: InstallEvent | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallEvent; emit() })
  window.addEventListener('appinstalled', () => { deferred = null; emit() })
}

export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

export function useCanPrompt() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l) }, () => !!deferred)
}
export async function promptInstall() {
  const event = deferred
  if (!event) return
  deferred = null
  emit()
  await event.prompt()
}
