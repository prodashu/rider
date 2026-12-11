// Pure geo helpers shared by the browser app, the demo bots and the tests. Points are [lon, lat].
export type LngLat = [number, number];
export type Maneuver = {
  type: number;
  instruction: string;
  verbal_pre_transition_instruction?: string;
  verbal_transition_alert_instruction?: string;
  begin_shape_index: number;
  bearing_before?: number;
  bearing_after?: number;
  street_names?: string[];
  length?: number;
  time?: number;
};
export type Route = { coords: LngLat[]; cum: number[]; length: number; maneuvers: Maneuver[]; time: number };
export type Track = { t: number | null; along: number; bad: number; off?: boolean };
export type Fix = { p: LngLat; t: number; acc: number; speed: number | null; heading: number | null };
export type Progress = { remaining: number; eta: number; next: number; toNext: number };
const R = 6371008.8;
const rad = (d: number) => (d * Math.PI) / 180;

export function dist(a: LngLat, b: LngLat) {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bearing(a: LngLat, b: LngLat) {
  const y = Math.sin(rad(b[0] - a[0])) * Math.cos(rad(b[1]));
  const x = Math.cos(rad(a[1])) * Math.sin(rad(b[1])) - Math.sin(rad(a[1])) * Math.cos(rad(b[1])) * Math.cos(rad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Google encoded polyline. Valhalla uses precision 6.
export function decode(str: string, precision = 6): LngLat[] {
  const f = 10 ** precision;
  const pts: LngLat[] = [];
  let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    const d = [0, 0];
    for (let k = 0; k < 2; k++) {
      let shift = 0, result = 0, b: number;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      d[k] = result & 1 ? ~(result >> 1) : result >> 1;
    }
    lat += d[0];
    lon += d[1];
    pts.push([lon / f, lat / f]);
  }
  return pts;
}

export function makeRoute(coords: LngLat[], maneuvers: Maneuver[] = [], time = 0): Route {
  if (coords.length === 1) coords = [coords[0], coords[0]];
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + dist(coords[i - 1], coords[i]));
  return { coords, cum, length: cum[cum.length - 1], maneuvers, time };
}

// Clamped point-to-segment projection in a local flat frame (accurate at route-segment scale).
export function project(p: LngLat, a: LngLat, b: LngLat) {
  const ky = (R * Math.PI) / 180, kx = Math.cos(rad(p[1])) * ky; // metres per degree, same sphere as dist()
  const ax = (a[0] - p[0]) * kx, ay = (a[1] - p[1]) * ky;
  const dx = (b[0] - a[0]) * kx, dy = (b[1] - a[1]) * ky;
  const L2 = dx * dx + dy * dy;
  const t = L2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / L2)) : 0;
  return { t, d: Math.hypot(ax + t * dx, ay + t * dy) };
}

// Nearest point on the route among segments overlapping [from, to] metres along it.
export function snap(route: Route, p: LngLat, from = -Infinity, to = Infinity) {
  const { coords, cum } = route;
  let best: { seg: number; d: number; along: number } | null = null;
  for (let i = 0; i < coords.length - 1; i++) {
    if (cum[i + 1] < from || cum[i] > to) continue;
    const r = project(p, coords[i], coords[i + 1]);
    if (!best || r.d < best.d) best = { seg: i, d: r.d, along: cum[i] + r.t * (cum[i + 1] - cum[i]) };
  }
  return best!; // makeRoute guarantees >= 1 segment and every window overlaps the route
}

// Route tracking, Mapbox/Ferrostar style: search a forward window around the last match first,
// full-scan only after a miss, so a road that doubles back can't teleport the rider.
// Off-route after 3 fixes in a row beyond max(50 m, accuracy). Fixes worse than 50 m are ignored.
export function track(route: Route, st: Track, fix: Fix): Track {
  if (fix.acc > 50) return st;
  const tol = Math.max(50, fix.acc || 0);
  const first = st.t == null;
  const dt = st.t == null ? 0 : Math.max(0, (fix.t - st.t) / 1000);
  let s = first
    ? snap(route, fix.p)
    : snap(route, fix.p, st.along - 50, st.along + (fix.speed ?? 30) * dt + (fix.acc || 0) + 100);
  let bad = s.d > tol ? st.bad + 1 : 0;
  if (bad >= 3) {
    const g = snap(route, fix.p);
    if (g.d <= tol) { s = g; bad = 0; }
  }
  if (bad) return { ...st, bad, off: bad >= 3 }; // keep the last good position while unsure
  return { t: fix.t, along: s.along, bad: 0, off: false };
}

// Remaining distance/time and the next maneuver (Valhalla maneuvers carry begin_shape_index).
export function progress(route: Route, along: number): Progress {
  const remaining = Math.max(0, route.length - along);
  const next = route.maneuvers.findIndex((m) => route.cum[m.begin_shape_index] > along + 1);
  return {
    remaining,
    eta: route.length ? (route.time * remaining) / route.length : 0,
    next,
    toNext: next < 0 ? 0 : route.cum[route.maneuvers[next].begin_shape_index] - along,
  };
}

// Point and heading at a distance along the route (used by the simulator and demo bots).
export function pointAt(route: Route, along: number): { p: LngLat; heading: number } {
  const { coords, cum } = route;
  const a = Math.min(Math.max(along, 0), route.length);
  let i = 0;
  while (i < coords.length - 2 && cum[i + 1] < a) i++;
  const seg = cum[i + 1] - cum[i];
  const t = seg ? (a - cum[i]) / seg : 0;
  return {
    p: [coords[i][0] + t * (coords[i + 1][0] - coords[i][0]), coords[i][1] + t * (coords[i + 1][1] - coords[i][1])],
    heading: bearing(coords[i], coords[i + 1]),
  };
}

const roundM = (m: number) => (m < 100 ? Math.round(m / 10) * 10 : Math.round(m / 50) * 50);

export function fmtDist(m: number) {
  const r = roundM(m);
  if (r < 1000) return `${r} m`;
  return `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km`;
}

export function sayDist(m: number) {
  const r = roundM(m);
  if (r < 1000) return `${r} meters`;
  const km = (m / 1000).toFixed(m < 9950 ? 1 : 0).replace(/\.0$/, '');
  return `${km} ${km === '1' ? 'kilometer' : 'kilometers'}`;
}

export function fmtDur(s: number) {
  const m = Math.round(s / 60);
  if (m < 1) return '<1 min';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}
