import { z } from 'zod';
import { dist, type LngLat } from './geo.ts';

export const LngLatZ = z.tuple([z.number(), z.number()]);
export const PlaceZ = z.object({ id: z.string(), name: z.string(), sub: z.string(), p: LngLatZ });
export type Place = z.infer<typeof PlaceZ>;
/** A search answer. `full` is false when only the backups answered: towns and landmarks, no shops or streets. */
export type Found = { items: Place[]; full: boolean };

const str = z.string().optional().catch(undefined);
const get = async (u: URL, signal: AbortSignal) => {
  const res = await fetch(u, { signal });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
};

// Photon: OSM search made for typing (shops, streets, everything). Free, fair-use, one server: it does go down.
const PhotonZ = z.object({
  features: z.array(
    z.object({
      properties: z.object({ name: str, housenumber: str, street: str, city: str, district: str, locality: str, state: str, osm_type: str, osm_id: z.number().optional().catch(undefined) }),
      geometry: z.object({ coordinates: LngLatZ }),
    }),
  ),
});
async function photon(text: string, near: LngLat, signal: AbortSignal): Promise<Place[]> {
  const u = new URL('https://photon.komoot.io/api/');
  u.searchParams.set('q', text);
  u.searchParams.set('limit', '6');
  u.searchParams.set('lang', 'en');
  u.searchParams.set('lat', near[1].toFixed(2)); // ~1 km precision is enough to bias results
  u.searchParams.set('lon', near[0].toFixed(2));
  return PhotonZ.parse(await get(u, signal)).features.map((f, i) => {
    const p = f.properties;
    const name = p.name || [p.housenumber, p.street].filter(Boolean).join(' ') || p.city || 'Pinned place';
    const sub = [...new Set([p.district || p.locality, p.city, p.state].filter((x) => x && x !== name))].join(', ');
    return { id: `${p.osm_type}${p.osm_id}-${i}`, name, sub, p: f.geometry.coordinates };
  });
}

// Backup 1, Open-Meteo geocoding (GeoNames): towns, villages, hills, falls. No key, made for typing.
const OpenMeteoZ = z.object({
  results: z
    .array(z.object({ id: z.number(), name: z.string(), latitude: z.number(), longitude: z.number(), feature_code: str, admin1: str, admin2: str, population: z.number().optional().catch(undefined) }))
    .optional()
    .catch(undefined),
});
export type Hit = Place & { prom: number; alias?: string }; // alias: the redirect title that led here ("Coorg" for Kodagu district)
async function openMeteo(text: string, signal: AbortSignal): Promise<Hit[]> {
  const u = new URL('https://geocoding-api.open-meteo.com/v1/search');
  u.searchParams.set('name', text);
  u.searchParams.set('count', '8');
  u.searchParams.set('language', 'en');
  u.searchParams.set('countryCode', 'IN'); // the backups serve Indian riders; Photon covers the world
  return (OpenMeteoZ.parse(await get(u, signal)).results ?? []).map((r) => ({
    id: `om${r.id}`,
    name: r.name,
    sub: [...new Set([r.admin2, r.admin1].filter((x) => x && x !== r.name))].join(', '),
    p: [r.longitude, r.latitude],
    prom: Math.log10((r.population ?? 0) + 10) + (/^PPL(C|A)/.test(r.feature_code ?? '') ? 1 : 0),
  }));
}

// Backup 2, Wikipedia title search with coordinates: malls, temples, viewpoints, hill stations. No key.
const WikiZ = z.object({
  query: z
    .object({
      pages: z.record(
        z.string(),
        z.object({ pageid: z.number(), title: z.string(), description: str, coordinates: z.array(z.object({ lat: z.number(), lon: z.number() })).optional().catch(undefined) }),
      ),
      redirects: z.array(z.object({ from: z.string(), to: z.string() })).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
});
const inIndia = ([lon, lat]: LngLat) => lat > 6 && lat < 37.5 && lon > 68 && lon < 97.5;
async function wiki(text: string, signal: AbortSignal): Promise<Hit[]> {
  const u = new URL('https://en.wikipedia.org/w/api.php');
  const title = text.replace(/(^|\s)\S/g, (c) => c.toUpperCase()); // its prefix search is case-sensitive: "jog falls" misses "Jog Falls"
  for (const [k, v] of Object.entries({ action: 'query', format: 'json', origin: '*', generator: 'prefixsearch', gpssearch: title, gpslimit: '10', prop: 'coordinates|description', coprimary: 'primary', redirects: '1' }))
    u.searchParams.set(k, v);
  const q = WikiZ.parse(await get(u, signal)).query;
  const alias = new Map(q?.redirects?.map((r) => [r.to, r.from]));
  return Object.values(q?.pages ?? {}).flatMap((pg) => {
    const c = pg.coordinates?.[0];
    const p: LngLat | null = c ? [c.lon, c.lat] : null;
    return p && inIndia(p) ? [{ id: `wp${pg.pageid}`, name: pg.title.replace(/, India$/, ''), sub: pg.description ?? '', p, prom: 4, alias: alias.get(pg.title) }] : [];
  });
}

// Pelias diffPlaces normalisation: no accents, lowercase, split on space, comma, dash, dot.
const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[ ,\-.]+/).filter(Boolean).join(' ');

/**
 * Merge backup results. Rank: text tier first (exact name, start of name, start of a later word, other), then within a tier
 * prominence / (1 + km / 25), Photon's location-bias shape (komoot/photon#296). Dedupe (after Pelias diffPlaces, plus distance):
 * names equal or one inside the other, under 3 km apart, means one place; the better-ranked copy stays.
 */
export function merge(text: string, near: LngLat, hits: Hit[], max = 6): Place[] {
  const q = norm(text);
  const tier = (n: string) => (n === q ? 0 : n.startsWith(q) ? 1 : n.includes(` ${q}`) ? 2 : 3);
  const ranked = hits
    .map((h) => ({ h, n: norm(h.name), d: dist(near, h.p) / 1000 }))
    .filter((x) => x.n) // an empty name is inside every name and would swallow its neighbours
    .map((x) => ({ ...x, t: Math.min(tier(x.n), x.h.alias ? tier(norm(x.h.alias)) : 3), s: x.h.prom / (1 + x.d / 25) }))
    .sort((a, b) => a.t - b.t || b.s - a.s);
  const out: (typeof ranked)[number][] = [];
  for (const x of ranked) {
    // same name and same area line reads as one row to the rider, however far apart the two points are
    if (out.some((o) => ((o.n.includes(x.n) || x.n.includes(o.n)) && dist(o.h.p, x.h.p) < 3000) || (o.n === x.n && o.h.sub === x.h.sub))) continue;
    out.push(x);
    if (out.length === max) break;
  }
  return out.map(({ h: { id, name, sub, p } }) => ({ id, name, sub, p }));
}

// After a Photon failure, skip it for a minute so each keystroke does not wait on a dead server.
let photonDownUntil = 0;
const withTimeout = (signal: AbortSignal, ms: number) => ('any' in AbortSignal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : signal); // any(): Safari 17.4+

/** Type-ahead search: Photon, or when it is down Open-Meteo + Wikipedia together. Throws only if every source failed. */
export async function searchPlaces(text: string, near: LngLat, signal: AbortSignal): Promise<Found> {
  if (Date.now() >= photonDownUntil) {
    try {
      return { items: await photon(text, near, withTimeout(signal, 3000)), full: true };
    } catch (e) {
      if (signal.aborted) throw e; // the user typed on; not an outage
      photonDownUntil = Date.now() + 60_000;
    }
  }
  const [a, b] = await Promise.allSettled([openMeteo(text, signal), wiki(text, signal)]);
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
  return { items: merge(text, near, [...(a.status === 'fulfilled' ? a.value : []), ...(b.status === 'fulfilled' ? b.value : [])]), full: false };
}

// Last resort, Nominatim: every OSM place, but its policy forbids search-as-you-type, so only on Enter or a tap.
const NominatimZ = z.array(
  z.object({
    lat: z.coerce.number(),
    lon: z.coerce.number(),
    name: str,
    display_name: z.string(),
    osm_type: str,
    osm_id: z.number().optional().catch(undefined),
    address: z.record(z.string(), z.string()).optional().catch(undefined),
  }),
);
export async function nominatim(text: string, near: LngLat, signal: AbortSignal): Promise<Place[]> {
  const u = new URL('https://nominatim.openstreetmap.org/search');
  for (const [k, v] of Object.entries({ q: text, format: 'jsonv2', limit: '6', addressdetails: '1', 'accept-language': 'en' })) u.searchParams.set(k, v);
  u.searchParams.set('viewbox', [near[0] - 1, near[1] + 1, near[0] + 1, near[1] - 1].map((n) => n.toFixed(2)).join(',')); // prefer nearby, not limited to it
  return NominatimZ.parse(await get(u, signal)).map((r, i) => {
    const a = r.address ?? {};
    const name = r.name || r.display_name.split(',')[0];
    const sub = [...new Set([a.suburb || a.neighbourhood, a.city || a.town || a.village, a.state].filter((x) => x && x !== name))].join(', ');
    return { id: `n${r.osm_type}${r.osm_id}-${i}`, name, sub, p: [r.lon, r.lat] };
  });
}
