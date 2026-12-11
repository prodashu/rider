// Stops along the road ahead (fuel, food, mechanic...), from OpenStreetMap via Overpass. Keyless.
// Query the next 60 km only: Douglas-Peucker-simplified route (keeps every point within eps of the road, so a corridor of
// R + eps still covers it; Visvalingam bounds area, not distance), then rank each hit by its projection onto the full route
// (snap: clamped point-to-segment projection), nearest ahead first.
import { z } from 'zod';
import { dist, project, snap, type LngLat, type Route } from './geo.ts';

export const STOPS = {
  fuel: { label: 'Fuel', tag: '["amenity"="fuel"]', fallback: 'Petrol pump' },
  food: { label: 'Food & chai', tag: '["amenity"~"^(restaurant|fast_food|cafe|food_court)$"]', fallback: 'Eatery' },
  mechanic: { label: 'Mechanic', tag: '["shop"~"^(motorcycle|motorcycle_repair|tyres)$"]', fallback: 'Bike mechanic' },
  hospital: { label: 'Hospital', tag: '["amenity"~"^(hospital|clinic)$"]', fallback: 'Hospital' },
  atm: { label: 'ATM', tag: '["amenity"="atm"]', fallback: 'ATM' },
  toilets: { label: 'Toilets', tag: '["amenity"="toilets"]', fallback: 'Toilets' },
} as const;
export type StopKind = keyof typeof STOPS;
export const STOP_KINDS = Object.keys(STOPS) as StopKind[];
/** `ahead`: metres along the road from the rider; `off`: metres from the road. */
export type Stop = { id: string; name: string; p: LngLat; ahead: number; off: number };

const AHEAD = 60e3, R = 1500, EPS = 150, MAX_PTS = 300;

export function simplify(pts: LngLat[], eps: number): LngLat[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const todo: [number, number][] = [[0, pts.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    let far = -1, fd = eps;
    for (let i = a + 1; i < b; i++) {
      const d = project(pts[i], pts[a], pts[b]).d;
      if (d > fd) [far, fd] = [i, d];
    }
    if (far > 0) {
      keep[far] = 1;
      todo.push([a, far], [far, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** The route from `along` metres to `along + ahead`, whole segments at both ends. */
export function windowOf(route: Route, along: number, ahead = AHEAD): LngLat[] {
  const { coords, cum } = route;
  let i0 = 0;
  while (i0 < coords.length - 2 && cum[i0 + 1] <= along) i0++;
  let i1 = i0 + 1;
  while (i1 < coords.length - 1 && cum[i1] < along + ahead) i1++;
  return coords.slice(i0, i1 + 1);
}

export function query(kind: StopKind, line: LngLat[]) {
  let eps = EPS, pts = simplify(line, eps);
  while (pts.length > MAX_PTS) pts = simplify(line, (eps *= 2));
  const around = pts.map(([lon, lat]) => `${lat.toFixed(5)},${lon.toFixed(5)}`).join(',');
  return `[out:json][timeout:25];nwr${STOPS[kind].tag}(around:${R + eps},${around});out tags center qt 300;`;
}

const ElZ = z.object({
  type: z.string(),
  id: z.number(),
  lat: z.number().optional(),
  lon: z.number().optional(),
  center: z.object({ lat: z.number(), lon: z.number() }).optional(),
  tags: z.record(z.string(), z.string()).optional(),
});
export type OsmEl = z.infer<typeof ElZ>;
const OverpassZ = z.object({ elements: z.array(ElZ) });

export function rank(route: Route, along: number, els: OsmEl[], kind: StopKind, n = 8): Stop[] {
  const hits = els.flatMap((e): Stop[] => {
    const c = e.center ?? (e.lat != null && e.lon != null ? { lat: e.lat, lon: e.lon } : null);
    if (!c) return [];
    const p: LngLat = [c.lon, c.lat];
    const s = snap(route, p, along, along + AHEAD + R);
    if (s.d > R || s.along < along) return []; // too far off the road, or already behind
    return [{ id: `${e.type}${e.id}`, name: e.tags?.name || e.tags?.brand || STOPS[kind].fallback, p, ahead: s.along - along, off: s.d }];
  });
  hits.sort((a, b) => a.ahead - b.ahead);
  const out: Stop[] = [];
  for (const h of hits) {
    // one pump is often mapped twice (a point and its forecourt): same name within 150 m is one stop
    if (out.some((o) => o.name === h.name && dist(o.p, h.p) < 150)) continue;
    out.push(h);
    if (out.length === n) break;
  }
  return out;
}

// Public Overpass servers: shared and busy, so one query per tap, a 30 s limit and a second server to fall back to.
const SERVERS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

export async function findStops(kind: StopKind, route: Route, along: number, signal: AbortSignal): Promise<Stop[]> {
  const body = new URLSearchParams({ data: query(kind, windowOf(route, along)) });
  let err: unknown = new Error('no stops server');
  for (const u of SERVERS) {
    try {
      const sig = 'any' in AbortSignal ? AbortSignal.any([signal, AbortSignal.timeout(30e3)]) : signal; // any(): Safari 17.4+
      const res = await fetch(u, { method: 'POST', body, signal: sig });
      if (!res.ok) throw new Error(`stops HTTP ${res.status}`);
      return rank(route, along, OverpassZ.parse(await res.json()).elements, kind); // an HTML error page fails here
    } catch (e) {
      if (signal.aborted) throw e;
      err = e;
    }
  }
  throw err;
}
