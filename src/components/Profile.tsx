// Profil altitudinal : le remplissage reprend les couleurs de pente. Glisser le doigt déplace le point sur la carte.
import { useState } from 'react'
import { slopeColor } from '../lib/analyze'
import type { LngLat, Profile } from '../lib/types'
import { fmt } from './ui'

export function ProfileChart({ profile, flat, onCursor }: { profile: Profile; flat?: boolean; onCursor(p: LngLat | null): void }) {
  const [i, setI] = useState<number | null>(null)
  // départ à gauche : une remontée monte, une piste descend
  const s = profile.samples
  const W = 340
  const H = 130
  const span = Math.max(profile.drop, 40)
  const x = (d: number) => (d / profile.length) * W
  const y = (z: number) => 8 + (1 - (z - profile.bottom) / span) * (H - 16)

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const d = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * profile.length
    const k = s.reduce((best, q, j) => (Math.abs(q.d - d) < Math.abs(s[best].d - d) ? j : best), 0)
    setI(k)
    onCursor(s[k].p)
  }
  const cur = i === null || !s[i] ? null : s[i]

  return (
    <figure>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="h-32 w-full touch-pan-y"
        onPointerDown={move}
        onPointerMove={(e) => (e.pointerType !== 'mouse' || e.buttons >= 0) && move(e)}
        onPointerLeave={() => {
          setI(null)
          onCursor(null)
        }}
        role="img"
        aria-label={`Profil : de ${fmt(s[0].z)} m à ${fmt(s[s.length - 1].z)} m sur ${fmt(profile.length)} m`}
      >
        {s.slice(1).map((q, j) => (
          <polygon key={j} points={`${x(s[j].d)},${H} ${x(s[j].d)},${y(s[j].z)} ${x(q.d) + 0.4},${y(q.z)} ${x(q.d) + 0.4},${H}`} fill={flat ? '#38BDF8' : slopeColor(q.slope) === '#111318' ? '#020617' : slopeColor(q.slope)} opacity={0.85} />
        ))}
        <polyline points={s.map((q) => `${x(q.d)},${y(q.z)}`).join(' ')} fill="none" stroke="var(--texte)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        {cur && <line x1={x(cur.d)} x2={x(cur.d)} y1={0} y2={H} stroke="var(--accent)" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
      </svg>
      <figcaption className="mt-1.5 flex justify-between text-sm text-doux">
        {cur ? (
          <span className="text-accent">
            À {fmt(cur.d)} m : altitude {fmt(cur.z)} m, pente {fmt(cur.slope)} %
          </span>
        ) : (
          <>
            <span>Départ {fmt(s[0].z)} m</span>
            <span>Glissez pour explorer</span>
            <span>Arrivée {fmt(s[s.length - 1].z)} m</span>
          </>
        )}
      </figcaption>
    </figure>
  )
}
