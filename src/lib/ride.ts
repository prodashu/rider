// Client ride engine: GPS (or simulator), routing, voice, crew sync. React reads it via useSyncExternalStore.
import { z } from 'zod';
import { bearing, decode, dist, makeRoute, pointAt, progress, sayDist, track } from './geo';
import type { Fix, LngLat, Maneuver, Progress, Route, Track } from './geo';
import type { Meet, PublicRider, PublicSignal, SignalKind } from './rooms';

// Avatar colours: dark enough for a white initial, none of them route-blue or help-red.
export const COLORS = ['#e8710a', '#d01884', '#188038', '#9334e6', '#007b83', '#b06000', '#795548', '#3f51b5'];
export const SIGNALS: Record<SignalKind, { label: string; card: string; say: string }> = {
  wait: { label: 'Wait up', card: 'Wait for me', say: 'wait for me' },
  fuel: { label: 'Fuel', card: 'Needs fuel', say: 'needs fuel' },
  break: { label: 'Break', card: 'Chai break?', say: 'wants a chai break' },
  help: { label: 'Help', card: 'Needs help', say: 'needs help, stopping now' },
  ok: { label: 'OK', card: 'Got it 👍', say: 'okay, got it' },
  msg: { label: 'Message', card: '', say: 'says' }, // card and speech carry the rider's own text
};
const VALHALLA = 'https://valhalla1.openstreetmap.de/route';
const ALPHA = 'abcdefghijkmnpqrstuvwxyz23456789';

/** max: crew limit the lead set (null or absent = no limit). */
export type Trip = { room: string; dest: LngLat; name: string; by: string; lead?: string; max?: number | null };
export type Me = { id: string; key: string; name: string; color: string };
type Flags = { gapB: number; arrived: boolean; lost: boolean; stopAt: number | null; stopSaid: boolean; batSaid: boolean };
/** What End shows: metres, seconds, m/s. */
export type Summary = { dist: number; time: number; moving: number; top: number };
export type Mate = PublicRider & { seenAt: number; flags: Flags };
export type Incoming = PublicSignal & { at: number };
export type View = {
  me: Fix | null;
  route: Route | null;
  routeId: number;
  prog: Progress | null;
  crew: Mate[];
  live: boolean;
  signal: Incoming | null;
  toast: { id: number; text: string } | null;
  said: { id: number; text: string } | null;
  gpsError: string | null;
  routeError: string | null;
  meet: Meet | null;
  max: number | null;
  muted: boolean;
  ended: boolean;
  now: number; // stamped on every update so renders stay pure
};

export const rid = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALPHA[b % 32]).join('');

export function loadMe(): Me {
  let m: Partial<Me> = {};
  try {
    m = JSON.parse(localStorage.getItem('saath:me') || '{}');
  } catch {}
  return {
    id: typeof m.id === 'string' && /^[a-z0-9]{8,24}$/.test(m.id) ? m.id : rid(12),
    key: typeof m.key === 'string' && m.key.length >= 16 ? m.key : rid(24),
    name: typeof m.name === 'string' ? m.name : '',
    color: m.color && COLORS.includes(m.color) ? m.color : COLORS[Math.floor(Math.random() * COLORS.length)],
  };
}
export const saveMe = (me: Me) => localStorage.setItem('saath:me', JSON.stringify(me));

export function tripPath(t: Trip, by: string) {
  const q = new URLSearchParams({ to: `${t.dest[1].toFixed(5)},${t.dest[0].toFixed(5)}`, n: t.name });
  if (by) q.set('by', by);
  if (t.lead) q.set('l', t.lead);
  return `/r/${t.room}?${q}`;
}

/** Share code = room id: 4 chars of ALPHA (no l, o, 0, 1) with at least one letter and one digit, e.g. K7P2. */
export function newCode() {
  for (;;) {
    const c = rid(4);
    if (/[a-z]/.test(c) && /\d/.test(c)) return c;
  }
}
export const fmtCode = (room: string) => room.toUpperCase();
export const normCode = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

// The ride this device is on, so a reload goes straight back to it. Cleared by End; ignored after 24 h.
const ACTIVE = 'saath:active';
const ActiveZ = z.object({ room: z.string(), at: z.number(), max: z.number().nullable().catch(null) });
type Active = z.infer<typeof ActiveZ>;
export function activeRide(): Active | null {
  try {
    const a = ActiveZ.safeParse(JSON.parse(localStorage.getItem(ACTIVE) || 'null'));
    return a.success && Date.now() - a.data.at < 24 * 3600e3 ? a.data : null;
  } catch {
    return null;
  }
}
function setActive(a: Active | null) {
  try {
    if (a) localStorage.setItem(ACTIVE, JSON.stringify(a));
    else localStorage.removeItem(ACTIVE);
  } catch {
    /* storage blocked: a reload just shows the join screen */
  }
}

/** Reserves the code for this trip on the server, so friends can join by typing it. */
export async function claimTrip(t: Trip, me: Me) {
  const res = await fetch(`/api/rooms/${t.room}/trip`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: me.id, key: me.key, lat: t.dest[1], lon: t.dest[0], name: t.name, by: t.by, max: t.max ?? null }),
  });
  if (!res.ok) throw new Error(res.status === 409 ? 'taken' : `HTTP ${res.status}`);
}

const TripReplyZ = z.object({ lat: z.number(), lon: z.number(), name: z.string(), by: z.string(), lead: z.string(), max: z.number().nullable(), riders: z.number() });

/** Resolves a typed code. null = no such ride. Throws on network trouble. */
export async function findTrip(code: string): Promise<(Trip & { riders: number }) | null> {
  const room = normCode(code);
  if (!/^[a-z0-9]{4,16}$/.test(room)) return null;
  const res = await fetch(`/api/rooms/${room}/trip`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (res.status === 429) throw new Error((await res.json().catch(() => ({}))).error || 'Too many tries');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const p = TripReplyZ.safeParse(await res.json().catch(() => null));
  if (!p.success) throw new Error('Odd reply from the server');
  const t = p.data;
  return { room, dest: [t.lon, t.lat], name: t.name, by: t.by, lead: t.lead, max: t.max, riders: t.riders };
}

const opt = <T extends z.ZodType>(t: T) => t.optional().catch(undefined); // an odd optional field never sinks the route
const ManeuverZ = z.object({
  type: z.number(), instruction: z.string(), begin_shape_index: z.number(),
  verbal_pre_transition_instruction: opt(z.string()), verbal_transition_alert_instruction: opt(z.string()),
  bearing_before: opt(z.number()), bearing_after: opt(z.number()), street_names: opt(z.array(z.string())),
  length: opt(z.number()), time: opt(z.number()),
}) satisfies z.ZodType<Maneuver>;
const ValhallaTripZ = z.object({
  legs: z.array(z.object({ shape: z.string(), maneuvers: z.array(ManeuverZ) })).min(1),
  summary: z.object({ time: z.number(), length: z.number() }),
});
export type ValhallaTrip = z.infer<typeof ValhallaTripZ>;

/** One motorcycle route from Valhalla. FOSSGIS public server: ≤1 req/s, so callers must throttle. */
export async function valhalla(from: Record<string, number>, to: LngLat, signal?: AbortSignal, via?: LngLat): Promise<ValhallaTrip> {
  const res = await fetch(VALHALLA, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      // `through`: pass the meet point without an arrival maneuver or a second leg
      locations: [from, ...(via ? [{ lon: via[0], lat: via[1], type: 'through' }] : []), { lon: to[0], lat: to[1] }],
      costing: 'motorcycle',
      directions_options: { units: 'kilometers', language: 'en-US' },
    }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.trip) throw Object.assign(new Error(j.error || `HTTP ${res.status}`), { code: j.error_code as number | undefined });
  const t = ValhallaTripZ.safeParse(j.trip);
  if (!t.success) throw new Error('Odd route reply');
  return t.data;
}

/** A short name for a spot (street, landmark): Photon reverse geocoding, Nominatim if Photon is down; null if both fail. */
export async function placeLabel(p: LngLat): Promise<string | null> {
  const at = `lat=${p[1].toFixed(5)}&lon=${p[0].toFixed(5)}`;
  try {
    const j = await fetch(`https://photon.komoot.io/reverse?${at}&limit=1`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json());
    const f = j.features?.[0]?.properties;
    return (f && (f.name || f.street || f.district || f.city)) || null;
  } catch {}
  try {
    const j = await fetch(`https://nominatim.openstreetmap.org/reverse?${at}&format=jsonv2&zoom=17&accept-language=en`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json());
    const a = j.address ?? {};
    return j.name || a.road || a.suburb || a.city || null;
  } catch {
    return null;
  }
}

export function parseTrip(room: string, q: URLSearchParams): Trip | null {
  const to = (q.get('to') || '').split(',').map(Number);
  if (!/^[a-z0-9]{4,16}$/.test(room) || to.length !== 2 || !to.every(Number.isFinite)) return null;
  if (Math.abs(to[0]) > 90 || Math.abs(to[1]) > 180) return null;
  const lead = q.get('l');
  return {
    room, dest: [to[1], to[0]], name: (q.get('n') || 'Destination').slice(0, 80), by: (q.get('by') || '').slice(0, 24),
    lead: lead && /^[a-z0-9]{8,24}$/.test(lead) ? lead : undefined,
  };
}

/** `?sim=lat,lon[&simv=m/s]` replaces GPS with a rider driving the route (desktop demo). */
export function parseSim(q: URLSearchParams): { start: LngLat; speed: number } | null {
  const s = (q.get('sim') || '').split(',').map(Number);
  if (s.length !== 2 || !s.every(Number.isFinite)) return null;
  return { start: [s[1], s[0]], speed: Math.min(Math.max(Number(q.get('simv')) || 12, 1), 60) };
}

/** Along-road gap in metres: positive = they are behind me. Each rider reports remaining distance on their own route. */
export function gapOf(m: Pick<Mate, 'rem'>, prog: Progress | null): number | null {
  return m.rem != null && prog ? m.rem - prog.remaining : null;
}

export class Ride {
  private view: View;
  private listeners = new Set<() => void>();
  private crewMap = new Map<string, Mate>();
  private trk: Track = { t: null, along: 0, bad: 0 };
  private routing = false;
  private lastRouteAt = 0;
  private spoken = new Set<string>();
  private seenSignals = new Set<string>();
  private lastPost = 0;
  private n = 0;
  private es: EventSource | null = null;
  private watchId: number | null = null;
  private timers: ReturnType<typeof setInterval>[] = [];
  private routeTimer?: ReturnType<typeof setTimeout>;
  private esTimer?: ReturnType<typeof setTimeout>;
  private wake: WakeLockSentinel | null = null;
  private warnedWake = false;
  private warnedFull = false;
  private meetDone = new Set<number>(); // meet points (by `at`) I've reached: stop routing through them
  private meetNear = new Set<number>();
  private routedVia = 0;
  private battery: { level: number; charging: boolean } | null = null;
  private stats = { start: 0, dist: 0, moving: 0, top: 0 };

  constructor(
    readonly trip: Trip,
    readonly me: Me,
    private sim: { start: LngLat; speed: number } | null = null,
  ) {
    this.view = {
      me: null, route: null, routeId: 0, prog: null, crew: [], live: false, signal: null, toast: null, said: null,
      gpsError: null, routeError: null, meet: null, max: trip.max ?? null, muted: localStorage.getItem('saath:muted') === '1', ended: false, now: Date.now(),
    };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  get = () => this.view;
  private set(patch: Partial<View>) {
    this.view = { ...this.view, ...patch, now: Date.now() };
    for (const fn of this.listeners) fn();
  }

  /** Call from a tap: iOS only allows speech and wake lock after a user gesture. */
  start() {
    const resumed = activeRide()?.room === this.trip.room;
    setActive({ room: this.trip.room, at: activeRide()?.at ?? Date.now(), max: this.trip.max ?? null });
    // Re-reserve the code: after a server restart it would otherwise point nowhere.
    if (this.trip.lead === this.me.id) void claimTrip(this.trip, this.me).catch(() => {});
    // A reload has no tap, and iOS keeps voice and wake lock off until one: the first touch turns them back on.
    document.addEventListener('pointerdown', this.onFirstTap, { once: true });
    this.say(resumed ? `Ride resumed to ${this.trip.name}.` : `Ride started to ${this.trip.name}.`);
    void this.keepAwake();
    // Chrome/Android only; others simply don't share a battery level
    (navigator as Navigator & { getBattery?: () => Promise<{ level: number; charging: boolean }> }).getBattery?.().then((b) => (this.battery = b), () => {});
    this.startGps();
    this.connect();
    this.timers.push(setInterval(() => this.tick(), 5000));
    document.addEventListener('visibilitychange', this.onVisible);
  }

  end() {
    if (this.view.ended) return; // double tap on End
    this.set({ ended: true });
    setActive(null);
    void this.api('leave', {}); // keepalive: the request outlives the page, so never make a rider wait on a slow network to end
    this.teardown();
  }

  /** Lead only. Riders already in stay; it only stops new joins. Sends in order, so the last choice wins. */
  setMax(max: number | null) {
    this.set({ max });
    this.maxChain = this.maxChain.then(() =>
      claimTrip({ ...this.trip, max }, this.me).then(
        () => {
          this.trip.max = max;
          const a = activeRide();
          if (a?.room === this.trip.room) setActive({ ...a, max });
        },
        () => this.toast('Rider limit not saved. Check your connection.'),
      ),
    );
  }
  private maxChain = Promise.resolve();

  summary(): Summary {
    const s = this.stats;
    return { dist: s.dist, time: s.start ? (Date.now() - s.start) / 1000 : 0, moving: s.moving, top: s.top };
  }

  private teardown() {
    this.es?.close();
    this.timers.forEach(clearInterval);
    clearTimeout(this.routeTimer);
    clearTimeout(this.esTimer);
    if (this.watchId != null) navigator.geolocation.clearWatch(this.watchId);
    void this.wake?.release().catch(() => {});
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    document.removeEventListener('visibilitychange', this.onVisible);
    document.removeEventListener('pointerdown', this.onFirstTap);
  }

  // ---------- device ----------
  private onVisible = () => {
    if (document.visibilityState === 'visible' && !this.view.ended && (!this.wake || this.wake.released)) void this.keepAwake();
  };

  private onFirstTap = () => {
    if (this.view.ended) return;
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.speak(new SpeechSynthesisUtterance(''));
    if (!this.wake || this.wake.released) void this.keepAwake();
  };

  private async keepAwake() {
    try {
      this.wake = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      this.wake = null;
    }
    if (!this.wake && !this.warnedWake) {
      this.warnedWake = true;
      this.toast('Keep your screen on: this browser can’t hold it awake, and GPS pauses when it sleeps.');
    }
  }

  say(text: string, urgent = false) {
    if (!text) return;
    this.set({ said: { id: ++this.n, text } });
    if (this.view.muted || typeof speechSynthesis === 'undefined') return;
    if (urgent) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-IN';
    const voice = speechSynthesis.getVoices().find((v) => v.lang.replace('_', '-') === 'en-IN');
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }

  toggleMute() {
    const muted = !this.view.muted;
    localStorage.setItem('saath:muted', muted ? '1' : '0');
    if (muted && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.set({ muted });
    if (!muted) this.say('Voice on.');
  }

  toast(text: string) {
    this.set({ toast: { id: ++this.n, text } });
  }

  // ---------- GPS ----------
  private startGps() {
    if (this.sim) return this.startSim(this.sim);
    if (!navigator.geolocation) return this.set({ gpsError: 'This browser can’t read your location.' });
    this.watchId = navigator.geolocation.watchPosition(
      (pos) => this.onFix(pos.coords, pos.timestamp || Date.now()),
      (e) => {
        if (e.code === e.PERMISSION_DENIED)
          this.set({ gpsError: 'Location is blocked. Allow location for this site in your browser settings, then reload.' });
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 },
    );
  }

  private startSim({ start, speed }: { start: LngLat; speed: number }) {
    let along = 0;
    let route: Route | null = null;
    this.timers.push(
      setInterval(() => {
        route ??= this.view.route;
        let p = start, heading: number | null = null, v = 0;
        if (route) {
          along = Math.min(along + speed, route.length);
          ({ p, heading } = pointAt(route, along));
          v = along < route.length ? speed : 0;
        }
        this.onFix({ latitude: p[1], longitude: p[0], accuracy: 5, speed: v, heading }, Date.now());
      }, 1000),
    );
  }

  private onFix(c: { latitude: number; longitude: number; accuracy: number; speed: number | null; heading: number | null }, t: number) {
    const p: LngLat = [c.longitude, c.latitude];
    const prev = this.view.me;
    const speed = c.speed != null && Number.isFinite(c.speed) ? c.speed : null;
    let heading = c.heading != null && Number.isFinite(c.heading) && (speed ?? 0) > 1 ? c.heading : null;
    if (heading == null && prev && dist(prev.p, p) > 8) heading = bearing(prev.p, p);
    const fix: Fix = { p, t, acc: c.accuracy, speed, heading: heading ?? prev?.heading ?? null };
    let prog = this.view.prog;
    const route = this.view.route;
    if (!route) void this.requestRoute(fix);
    else {
      this.trk = track(route, this.trk, fix);
      if (this.trk.off) void this.requestRoute(fix);
      if (this.trk.t != null) prog = progress(route, this.trk.along);
    }
    this.tally(prev, fix);
    this.set({ me: fix, prog, gpsError: null });
    this.meetCheck(p);
    if (prog) this.voiceNav(prog, fix);
    this.post(fix, prog);
  }

  // Ride summary. GPS jitter adds fake metres: count only fixes good to 50 m, skip jumps (tunnels, GPS reacquired).
  private tally(prev: Fix | null, fix: Fix) {
    const s = this.stats;
    s.start ||= fix.t;
    if ((fix.speed ?? 0) <= 70) s.top = Math.max(s.top, fix.speed ?? 0);
    if (!prev || fix.acc > 50) return;
    const dt = (fix.t - prev.t) / 1000, d = dist(prev.p, fix.p);
    if (dt <= 0 || dt > 30 || d / dt > 70) return;
    if ((fix.speed ?? d / dt) > 1.5) {
      s.dist += d;
      s.moving += dt;
    }
  }

  // ---------- meet point ----------
  private meetVia() {
    const m = this.view.meet;
    return m && !this.meetDone.has(m.at) ? { p: [m.lon, m.lat] as LngLat, at: m.at } : null;
  }

  private meetCheck(p: LngLat) {
    const via = this.meetVia(), m = this.view.meet;
    if (!via || !m) return;
    const d = dist(p, via.p);
    if (d < 60) {
      this.meetDone.add(m.at);
      this.say(`You're at the meet point, ${m.label}.`);
    } else if (d < 500 && !this.meetNear.has(m.at)) {
      this.meetNear.add(m.at);
      this.say(`Meet point in ${sayDist(d)}, ${m.label}.`);
    }
  }

  private applyMeet(m: Meet | null, live: boolean) {
    if ((this.view.meet?.at ?? 0) === (m?.at ?? 0)) return;
    if (m && this.view.me && dist(this.view.me.p, [m.lon, m.lat]) < 60) this.meetDone.add(m.at); // already standing there
    this.set({ meet: m });
    if (live) this.say(m ? `${m.by === this.me.name ? 'Meet point set' : `${m.by} set a meet point`}: ${m.label}.` : 'Meet point cleared.');
    this.reroute();
  }

  /** Any rider can set it; the server broadcasts it and every rider's route then goes through it. */
  async setMeet(p: LngLat, name?: string) {
    const label = name ?? (await placeLabel(p)) ?? 'Meet point';
    return this.meetSaved(await this.api('meet', { lat: +p[1].toFixed(6), lon: +p[0].toFixed(6), label }));
  }

  async clearMeet() {
    return this.meetSaved(await this.api('meet', { clear: true }));
  }

  private meetSaved(res: Response | null) {
    if (res?.ok) return true;
    this.toast(
      res?.status === 403 ? 'Waiting for your GPS. Try again in a moment.' : res?.status === 429 ? 'One change per second.' : 'Meet point not saved. Check your connection.',
    );
    return false;
  }

  // ---------- routing ----------
  private async requestRoute(fix: Fix) {
    const now = Date.now();
    if (this.routing || now - this.lastRouteAt < 10e3 || this.view.ended) return; // FOSSGIS Valhalla allows ≤1 req/s; reroute ≤ every 10 s
    this.routing = true;
    this.lastRouteAt = now;
    const rerouting = !!this.view.route;
    try {
      const from: Record<string, number> = { lon: fix.p[0], lat: fix.p[1] };
      const via = this.meetVia();
      if (fix.heading != null && (fix.speed ?? 0) > 3) Object.assign(from, { heading: Math.round(fix.heading) % 360, heading_tolerance: 45 });
      const trip = await valhalla(from, this.trip.dest, undefined, via?.p);
      this.routedVia = via?.at ?? 0;
      const leg = trip.legs[0];
      const route = makeRoute(decode(leg.shape), leg.maneuvers, trip.summary.time);
      this.trk = track(route, { t: null, along: 0, bad: 0 }, this.view.me ?? fix);
      this.spoken.clear();
      this.set({ route, routeId: this.view.routeId + 1, prog: progress(route, this.trk.along), routeError: null });
      const first = leg.maneuvers[0]?.verbal_pre_transition_instruction ?? '';
      this.say(rerouting ? `New route. ${first}` : first, rerouting);
      if ((this.meetVia()?.at ?? 0) !== this.routedVia) this.reroute(); // meet point changed while this request was out
    } catch (e) {
      // 154: the public server's 1,500 km limit. Moving won't fix that soon, so ask again in 5 min, not every 10 s.
      if ((e as { code?: number }).code === 154) {
        this.lastRouteAt = now + 5 * 60e3;
        this.set({ routeError: 'Over 1,500 km away, too far for turn-by-turn. Crew map still works.' });
        return;
      }
      this.set({ routeError: `${(e as Error).message}. Retrying…` });
      clearTimeout(this.routeTimer);
      this.routeTimer = setTimeout(() => this.view.me && void this.requestRoute(this.view.me), 10_500);
    } finally {
      this.routing = false;
    }
  }

  /** Meet point changed: route again in ~1 s (FOSSGIS allows ≤1 req/s), not after the usual 10 s. */
  private reroute() {
    if (this.view.ended) return;
    this.lastRouteAt = Math.min(this.lastRouteAt, Date.now() - 10e3);
    clearTimeout(this.routeTimer);
    this.routeTimer = setTimeout(() => this.view.me && void this.requestRoute(this.view.me), 1100);
  }

  // Valhalla voice timing (PR 4506): alert ~15 s before the maneuver, the instruction itself ~5 s before.
  private voiceNav(pr: Progress, fix: Fix) {
    const route = this.view.route;
    if (!route || pr.next < 0) return;
    const m = route.maneuvers[pr.next];
    const v = Math.max(fix.speed ?? 8, 4);
    const k = String(pr.next);
    if (pr.toNext <= Math.max(v * 5, 30)) {
      if (this.spoken.has(k + 'p')) return;
      this.spoken.add(k + 'p').add(k + 'a');
      this.say(m.verbal_pre_transition_instruction || m.instruction, true);
    } else if (pr.toNext <= Math.max(v * 15, 150) && !this.spoken.has(k + 'a')) {
      this.spoken.add(k + 'a');
      const text = m.verbal_transition_alert_instruction || m.instruction;
      this.say(`In ${sayDist(pr.toNext)}, ${text.charAt(0).toLowerCase()}${text.slice(1)}`);
    }
  }

  // ---------- crew sync ----------
  private api(action: string, data: object) {
    return fetch(`/api/rooms/${this.trip.room}/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: this.me.id, key: this.me.key, ...data }),
      keepalive: true,
    }).catch(() => null);
  }

  private post(fix: Fix, prog: Progress | null) {
    const now = Date.now();
    if (now - this.lastPost < 3000 || this.view.ended) return;
    this.lastPost = now;
    void this.api('pos', {
      name: this.me.name,
      color: this.me.color,
      lat: +fix.p[1].toFixed(6),
      lon: +fix.p[0].toFixed(6),
      acc: Math.round(Math.min(fix.acc, 1e5)),
      heading: fix.heading == null ? null : Math.round(fix.heading) % 360,
      speed: fix.speed == null ? null : Math.min(+fix.speed.toFixed(1), 200),
      rem: prog ? Math.round(prog.remaining) : null,
      eta: prog ? Math.round(prog.eta) : null,
      bat: this.battery && !this.battery.charging ? Math.round(this.battery.level * 100) : null,
      t: fix.t,
    }).then((r) => {
      if (r?.status === 403 && !this.warnedFull) {
        this.warnedFull = true;
        this.toast(`This ride is full, so your position isn’t shared. Ask ${this.trip.by || 'the leader'} to raise the limit.`);
      }
    });
  }

  async send(kind: SignalKind, text?: string) {
    const res = await this.api('signal', { kind, text, name: this.me.name, color: this.me.color });
    if (res?.ok) return true;
    const why = res && ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
    this.toast(res?.status === 429 ? 'Wait a second between signals.' : why ? `Not sent: ${why}.` : 'Not sent. Check your connection.');
    return false;
  }

  private connect() {
    this.es?.close();
    const es = new EventSource(`/api/rooms/${this.trip.room}/stream`);
    this.es = es;
    const data = (e: Event) => JSON.parse((e as MessageEvent).data);
    es.onopen = () => this.set({ live: true });
    es.onerror = () => {
      this.set({ live: false });
      if (es.readyState === EventSource.CLOSED && !this.view.ended) {
        clearTimeout(this.esTimer);
        this.esTimer = setTimeout(() => this.connect(), 5000);
      }
    };
    es.addEventListener('snapshot', (e) => {
      const d = data(e) as { riders: PublicRider[]; signals: PublicSignal[]; meet: Meet | null };
      this.applyMeet(d.meet, false);
      const ids = new Set(d.riders.map((r) => r.id));
      for (const id of this.crewMap.keys()) if (!ids.has(id)) this.crewMap.delete(id);
      for (const r of d.riders) this.upsert(r, false);
      for (const s of d.signals) this.onSignal(s);
      this.publishCrew();
    });
    es.addEventListener('rider', (e) => this.upsert(data(e), true));
    es.addEventListener('signal', (e) => this.onSignal(data(e)));
    es.addEventListener('meet', (e) => this.applyMeet(data(e), true));
    es.addEventListener('leave', (e) => {
      const m = this.crewMap.get(data(e).id);
      if (!m) return;
      this.crewMap.delete(m.id);
      this.say(`${m.name} left the ride.`);
      this.publishCrew();
    });
    es.addEventListener('full', () => this.toast('This ride is full.'));
  }

  private upsert(r: PublicRider, live: boolean) {
    if (r.id === this.me.id) return;
    const old = this.crewMap.get(r.id);
    const m: Mate = {
      ...r,
      seenAt: Date.now() - (r.age || 0),
      flags: old?.flags ?? { gapB: 0, arrived: false, lost: !live && r.age > 60e3, stopAt: null, stopSaid: false, batSaid: false },
    };
    this.crewMap.set(r.id, m);
    if (!old && live) this.say(`${m.name} joined the ride.`);
    if (m.flags.lost && Date.now() - m.seenAt < 60e3) {
      m.flags.lost = false;
      this.say(`${m.name} is back online.`);
    }
    this.crewAlerts(m);
    if (live) this.publishCrew();
  }

  private publishCrew() {
    this.set({ crew: [...this.crewMap.values()] });
  }

  private crewAlerts(m: Mate) {
    const f = m.flags, now = Date.now();
    if (m.rem != null && m.rem < 100) {
      if (!f.arrived) {
        f.arrived = true;
        this.say(`${m.name} reached ${this.trip.name}.`);
      }
      return;
    }
    const g = gapOf(m, this.view.prog);
    if (g != null) {
      const a = Math.abs(g), b = a >= 1500 ? Math.floor(a / 1000) : 0;
      if (b > f.gapB) {
        f.gapB = b;
        this.say(`${m.name} is ${b} kilometers ${g > 0 ? 'behind' : 'ahead'}.`);
      } else if (a < 1000) f.gapB = 0; // re-arm once they close up
    }
    if (m.bat != null && m.bat <= 15 && !f.batSaid) {
      f.batSaid = true;
      this.say(`${m.name}'s phone battery is at ${m.bat} percent.`);
    } else if (m.bat != null && m.bat > 25) f.batSaid = false;
    if (m.speed != null && m.speed < 1) {
      f.stopAt ??= now;
      if (!f.stopSaid && now - f.stopAt > 180e3) {
        f.stopSaid = true;
        this.say(`${m.name} has stopped.`);
      }
    } else if ((m.speed ?? 0) > 3) {
      f.stopAt = null;
      f.stopSaid = false;
    }
  }

  private tick() {
    const now = Date.now();
    for (const m of this.crewMap.values()) {
      if (!m.flags.lost && !m.flags.arrived && now - m.seenAt > 60e3) {
        m.flags.lost = true;
        this.say(`Lost ${m.name}'s signal.`);
      }
      this.crewAlerts(m);
    }
    this.publishCrew(); // refreshes "last seen" labels
  }

  private onSignal(s: PublicSignal) {
    if (this.seenSignals.has(s.sid) || s.age > 120e3) return;
    this.seenSignals.add(s.sid);
    if (s.from === this.me.id) return;
    this.say(s.kind === 'msg' ? `${s.name} says: ${s.text}` : `${s.name}: ${SIGNALS[s.kind].say}.`, s.kind === 'help');
    navigator.vibrate?.(s.kind === 'help' ? [400, 150, 400, 150, 400] : [200, 100, 200]);
    this.set({ signal: { ...s, at: Date.now() - s.age } });
  }

  dismissSignal() {
    this.set({ signal: null });
  }

  speakStatus() {
    const { crew, prog } = this.view;
    const parts = crew.map((m) => {
      const g = gapOf(m, prog);
      if (g == null) return `${m.name}: position unknown.`;
      return Math.abs(g) < 150 ? `${m.name} is with you.` : `${m.name}, ${sayDist(Math.abs(g))} ${g > 0 ? 'behind' : 'ahead'}.`;
    });
    this.say([prog ? `${sayDist(prog.remaining)} to go.` : '', ...parts].join(' ').trim() || 'No crew yet.', true);
  }
}
