import { useId } from 'react';
import { Flag } from '@phosphor-icons/react';
import type { Maneuver } from '@/lib/geo';

const ARRIVE = [4, 5, 6];
const UTURN_RIGHT = 12, UTURN_LEFT = 13;

/** One arrow for every maneuver: drawn from Valhalla's bearing change, so slight/sharp/roundabout exits all read true. */
export function TurnIcon({ m, size = 44 }: { m?: Maneuver; size?: number }) {
  const id = useId();
  if (!m) return null;
  if (ARRIVE.includes(m.type)) return <Flag size={size * 0.8} weight="bold" />;
  let d: string;
  if (m.type === UTURN_RIGHT || m.type === UTURN_LEFT) {
    d = m.type === UTURN_RIGHT ? 'M16 42 V20 a8 8 0 0 1 16 0 V30' : 'M32 42 V20 a8 8 0 0 0 -16 0 V30';
  } else {
    const before = m.bearing_before ?? 0;
    const after = m.bearing_after ?? before;
    const a = Math.max(-160, Math.min(160, ((after - before + 540) % 360) - 180));
    const r = (a * Math.PI) / 180;
    d = `M24 42 V24 L${(24 + 15 * Math.sin(r)).toFixed(1)} ${(24 - 15 * Math.cos(r)).toFixed(1)}`;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <defs>
        <marker id={id} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="3" markerHeight="3" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill="currentColor" />
        </marker>
      </defs>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" markerEnd={`url(#${id})`} />
    </svg>
  );
}
