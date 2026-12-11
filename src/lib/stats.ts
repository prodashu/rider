// Usage counts per day (India time), saved with persist.ts. Counts only: no ids, no IPs, no places.
import { load, saver } from './persist.ts';

export const KINDS = ['views', 'visitors', 'newVisitors', 'rides', 'joins', 'signals', 'meets'] as const;
export type Kind = (typeof KINDS)[number];
type Data = { days: Record<string, Partial<Record<Kind, number>>> };

const g = globalThis as unknown as { __stats?: Data };
export const stats: Data = (g.__stats ??= load<Data>('stats.json', { days: {} }));
const store = saver('stats.json', () => stats);

export const dayOf = (t = Date.now()) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD

export function count(kind: Kind, n = 1) {
  const d = dayOf();
  const day = (stats.days[d] ??= {});
  day[kind] = (day[kind] ?? 0) + n;
  const keys = Object.keys(stats.days);
  if (keys.length > 400) for (const k of keys.sort().slice(0, keys.length - 400)) delete stats.days[k];
  store.save();
}

/** The last `n` days, newest first. */
export const lastDays = (n: number) => Array.from({ length: n }, (_, i) => dayOf(Date.now() - i * 864e5));

/** Sum of each kind over the last `days` days, today included. */
export function total(days: number) {
  const out = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;
  for (let i = 0; i < days; i++) {
    const day = stats.days[dayOf(Date.now() - i * 864e5)];
    if (day) for (const k of KINDS) out[k] += day[k] ?? 0;
  }
  return out;
}
