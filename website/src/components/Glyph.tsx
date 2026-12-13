import { REGION_COLOR, type Region } from '../lib/runs';

/** The Ethosutra mark: six lands in a ring around an inner sea, crossed by a single thread (sutra). */
export function Sigil({ size = 28, title = 'Ethosutra' }: { size?: number; title?: string }) {
  const segs = Array.from({ length: 6 }, (_, k) => {
    const a0 = ((k * 60 - 90 + 7) * Math.PI) / 180;
    const a1 = ((k * 60 - 90 + 53) * Math.PI) / 180;
    const R = 13,
      r = 8.2;
    const p = (rad: number, a: number) => `${16 + rad * Math.cos(a)} ${16 + rad * Math.sin(a)}`;
    return `M ${p(R, a0)} A ${R} ${R} 0 0 1 ${p(R, a1)} L ${p(r, a1)} A ${r} ${r} 0 0 0 ${p(r, a0)} Z`;
  });
  return (
    // an empty title marks the sigil as decorative (beside the wordmark): hidden from assistive technology
    <svg width={size} height={size} viewBox="0 0 32 32" {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true })}>
      {title && <title>{title}</title>}
      <circle cx="16" cy="16" r="6.2" fill="#365d70" opacity="0.9" />
      {segs.map((d, i) => (
        <path key={i} d={d} fill="#d4bc84" opacity={0.92 - i * 0.06} />
      ))}
      <path d="M 3 21.5 C 10 14, 22 26, 29 10.5" stroke="#f1ebdd" strokeWidth="0.9" fill="none" opacity="0.85" />
    </svg>
  );
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * An abstract identity mark for a simulated person, generated only from their id, generation and life span.
 * It is not a portrait and implies no appearance: the ring count is the generation, the arc is the share of
 * the century they lived, the notches come from a hash of the id.
 */
export function PersonGlyph({
  id,
  region,
  generation,
  lifeShare,
  alive,
  founder,
  size = 44,
}: {
  id: string;
  region: Region;
  generation: number;
  lifeShare: number;
  alive: boolean;
  founder: boolean;
  size?: number;
}) {
  const h = hash(id);
  const c = REGION_COLOR[region];
  const notches = 5 + (h % 7);
  const rot = (h >>> 3) % 360;
  const rings = Math.min(6, generation + 1);
  const arc = Math.max(0.04, Math.min(1, lifeShare));
  const R = 20;
  const a0 = -Math.PI / 2;
  const a1 = a0 + arc * Math.PI * 2;
  const large = arc > 0.5 ? 1 : 0;
  const arcPath =
    arc >= 0.999
      ? `M 24 ${24 - R} A ${R} ${R} 0 1 1 23.99 ${24 - R}`
      : `M ${24 + R * Math.cos(a0)} ${24 + R * Math.sin(a0)} A ${R} ${R} 0 ${large} 1 ${24 + R * Math.cos(a1)} ${24 + R * Math.sin(a1)}`;
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="person-glyph">
      <circle cx="24" cy="24" r={R} fill="none" stroke="rgba(241,235,221,0.2)" strokeWidth="1.2" />
      <path d={arcPath} fill="none" stroke={c} strokeWidth={alive ? 2.6 : 1.9} strokeLinecap="round" />
      {Array.from({ length: rings }, (_, i) => (
        <circle key={i} cx="24" cy="24" r={4 + i * 2.6} fill="none" stroke={c} strokeOpacity={0.4 + 0.12 * (rings - i)} strokeWidth="1.1" />
      ))}
      <g transform={`rotate(${rot} 24 24)`}>
        {Array.from({ length: notches }, (_, i) => {
          const a = (i / notches) * Math.PI * 2;
          const len = 2 + ((h >>> (i % 24)) & 3);
          return (
            <line
              key={i}
              x1={24 + (R - 3) * Math.cos(a)}
              y1={24 + (R - 3) * Math.sin(a)}
              x2={24 + (R - 3 - len) * Math.cos(a)}
              y2={24 + (R - 3 - len) * Math.sin(a)}
              stroke="rgba(241,235,221,0.62)"
              strokeWidth="1.2"
            />
          );
        })}
      </g>
      {founder && <circle cx="24" cy="24" r="1.8" fill={c} />}
    </svg>
  );
}
