// In-memory ride rooms with SSE fan-out. Trips and meet points are also saved to disk (persist.ts); positions are not.
import { z } from 'zod';
import { load, saver } from './persist.ts';
import { count } from './stats.ts';
// shortcut: state lives in one Node process (fine for `next start` on one box); for multi-instance
// hosting such as Vercel, move rooms + fan-out to Redis pub/sub or a realtime service.
export const SIGNAL_KINDS = ['wait', 'fuel', 'break', 'help', 'ok', 'msg'] as const;
export type SignalKind = (typeof SIGNAL_KINDS)[number];

export type PublicRider = {
  id: string;
  name: string;
  color: string;
  lat: number;
  lon: number;
  acc: number | null;
  heading: number | null;
  speed: number | null;
  rem: number | null;
  eta: number | null;
  /** phone battery %, null when charging or unknown */
  bat: number | null;
  age: number;
};
export type PublicSignal = { sid: string; from: string; name: string; color: string; kind: SignalKind; text?: string; age: number };
type Rider = Omit<PublicRider, 'age'> & { key: string; t: number; seen: number; lastSignal: number };
type Signal = Omit<PublicSignal, 'age'> & { at: number };
export type Send = (event: string, data?: unknown) => void;
/** What a share code resolves to. `lead` is the rider id of whoever created the ride. */
/** max: most riders the lead allows (2..40), null for no limit. */
export type TripInfo = { lat: number; lon: number; name: string; by: string; lead: string; max: number | null };
/** Where the crew regroups; every rider routes through it until they reach it. */
export type Meet = { lat: number; lon: number; label: string; by: string; at: number };
type Room = { riders: Map<string, Rider>; subs: Set<Send>; signals: Signal[]; touched: number; trip?: TripInfo & { key: string }; meet?: Meet };

const LIMIT = { rooms: 5000, riders: 40, subs: 120, signals: 20, idleMs: 12 * 3600e3, riderIdleMs: 3 * 3600e3 };
const ROOM_ID = /^[a-z0-9]{4,16}$/; // 4-char share codes; older links used 10
const RIDER_ID = /^[a-z0-9]{8,24}$/;
const COLOR = /^#[0-9a-f]{6}$/i;

// Kept on globalThis so dev hot-reloads and separately bundled route chunks share one store.
const g = globalThis as unknown as { __rooms?: Map<string, Room>; __roomsTimer?: ReturnType<typeof setInterval> };
type Saved = Record<string, { trip: NonNullable<Room['trip']>; meet?: Meet; touched: number }>;
export const rooms: Map<string, Room> = (g.__rooms ??= new Map(
  Object.entries(load<Saved>('rooms.json', {})).map(([id, s]) => [id, { riders: new Map(), subs: new Set(), signals: [], ...s }]),
));
const store = saver('rooms.json', () => {
  const out: Saved = {};
  for (const [id, r] of rooms) if (r.trip) out[id] = { trip: r.trip, meet: r.meet, touched: r.touched };
  return out;
});

g.__roomsTimer ??= setInterval(() => {
  const now = Date.now();
  for (const [id, r] of rooms) {
    for (const send of r.subs) send('ping');
    for (const [rid, x] of r.riders) if (now - x.seen > LIMIT.riderIdleMs) r.riders.delete(rid);
    if (!r.subs.size && now - r.touched > LIMIT.idleMs && rooms.delete(id) && r.trip) store.save();
  }
}, 20e3);
g.__roomsTimer.unref?.();

export const validRoom = (id: string) => ROOM_ID.test(id);

/** Who is on the road right now: riders seen in the last minute, and the rides they are in. */
export function liveCounts(now = Date.now()) {
  let riders = 0, rides = 0, watching = 0;
  for (const r of rooms.values()) {
    let n = 0;
    for (const x of r.riders.values()) if (now - x.seen < 60e3) n++;
    riders += n;
    if (n) rides++;
    watching += r.subs.size;
  }
  return { riders, rides, watching, codes: rooms.size };
}

/** A room someone is actually using: claimed by a creator or holding riders. */
export const liveRoom = (id: string) => {
  const r = rooms.get(id);
  return !!r && (!!r.trip || r.riders.size > 0);
};

// 4-char codes are guessable by brute force, so lookups of rooms nobody uses are rate-limited per client.
// shortcut: in-memory and keyed on x-forwarded-for, which a client can forge when no proxy sets it; put a real
// rate limiter (edge/WAF) in front before going public.
const MISS = { max: 20, windowMs: 10 * 60e3 };
const misses: Map<string, { n: number; start: number }> = ((globalThis as { __misses?: Map<string, { n: number; start: number }> }).__misses ??= new Map());

/** Records a lookup of an unused room. false = this client has guessed too often; refuse it. */
export function allowMiss(client: string, now = Date.now()) {
  let m = misses.get(client);
  if (!m || now - m.start > MISS.windowMs) {
    if (misses.size > 10_000) misses.clear(); // bound memory; worst case a burst of clients gets a fresh window
    m = { n: 0, start: now };
    misses.set(client, m);
  }
  return ++m.n <= MISS.max;
}

function getRoom(id: string): Room | null {
  let r = rooms.get(id);
  if (!r) {
    if (rooms.size >= LIMIT.rooms) return null;
    r = { riders: new Map(), subs: new Set(), signals: [], touched: Date.now() };
    rooms.set(id, r);
  }
  return r;
}

const pub = (x: Rider, now: number): PublicRider => ({
  id: x.id, name: x.name, color: x.color, lat: x.lat, lon: x.lon, acc: x.acc,
  heading: x.heading, speed: x.speed, rem: x.rem, eta: x.eta, bat: x.bat, age: now - x.seen,
});

function emit(r: Room, event: string, data: unknown) {
  for (const send of r.subs) send(event, data);
  r.touched = Date.now();
}

/** Adds a listener; it first receives a `snapshot`. Returns the unsubscribe function, or null when full. */
export function subscribe(id: string, send: Send): (() => void) | null {
  const r = getRoom(id);
  if (!r || r.subs.size >= LIMIT.subs) return null;
  const now = Date.now();
  send('snapshot', {
    riders: [...r.riders.values()].map((x) => pub(x, now)),
    signals: r.signals.filter((s) => now - s.at < 10 * 60e3).map(({ at, ...s }) => ({ ...s, age: now - at })),
    meet: r.meet ?? null,
  });
  r.subs.add(send);
  return () => {
    r.subs.delete(send);
    r.touched = Date.now();
  };
}

const cleanName = (v: unknown, max = 24) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');

type Result = { status: number; error?: string };
const fail = (status: number, error: string): Result => ({ status, error });
const OK: Result = { status: 204 };

/** The trip behind a share code, without the creator's key. Never creates a room. */
export function tripOf(id: string): (TripInfo & { riders: number }) | null {
  const r = validRoom(id) ? rooms.get(id) : undefined;
  const t = r?.trip;
  if (!r || !t) return null;
  const { lat, lon, name, by, lead, max } = t; // never the key
  return { lat, lon, name, by, lead, max, riders: r.riders.size };
}

// POST body schemas. Each check carries the error the client is shown.
const clean = (max = 24) => z.unknown().optional().transform((v) => cleanName(v, max)); // missing or not a string: empty
const range = (lo: number, hi: number, e: string) => z.number(e).min(lo, e).max(hi, e); // z.number() already refuses NaN and Infinity
const coord = (e: string) => ({ lat: range(-90, 90, e), lon: range(-180, 180, e) });
const Auth = z.object({ id: z.string('bad rider').regex(RIDER_ID, 'bad rider'), key: z.string('bad key').min(16, 'bad key').max(64, 'bad key') });
const TripBody = z.object({
  ...coord('bad trip'),
  name: clean(80).refine(Boolean, 'bad trip'),
  by: clean(),
  max: z.int('bad crew limit').min(2, 'bad crew limit').max(LIMIT.riders, 'bad crew limit').nullish(),
});
const MeetBody = z.object({ ...coord('bad meet point'), label: clean(40) });
const Who = z.object({ name: clean().refine(Boolean, 'bad name or color'), color: z.string('bad name or color').regex(COLOR, 'bad name or color') });
const SignalBody = z.object({ kind: z.enum(SIGNAL_KINDS, 'bad signal'), text: clean(80) });
const e = 'bad position';
const PosBody = z.object({
  ...coord(e), t: range(0, 1e14, e),
  acc: range(0, 1e5, e).nullish(), heading: range(0, 360, e).nullish(), speed: range(0, 200, e).nullish(),
  rem: range(0, 1e8, e).nullish(), eta: range(0, 1e7, e).nullish(), bat: range(0, 100, e).nullish(),
});
const bad = (r: { error: z.ZodError }) => fail(400, r.error.issues[0]?.message ?? 'bad body');

/** Handles POST trip | pos | signal | meet | leave. The body is untrusted JSON. */
export function handle(id: string, action: string, b: unknown): Result {
  if (!validRoom(id)) return fail(400, 'bad room');
  if (!['trip', 'pos', 'signal', 'meet', 'leave'].includes(action)) return fail(404, 'unknown action');
  if (!b || typeof b !== 'object') return fail(400, 'bad body');
  const auth = Auth.safeParse(b);
  if (!auth.success) return bad(auth);
  const { id: rid, key } = auth.data;
  const r = getRoom(id);
  if (!r) return fail(503, 'server busy');
  const x = r.riders.get(rid);
  if (x && x.key !== key) return fail(403, 'not your rider');
  const now = Date.now();

  if (action === 'trip') {
    // First claim wins; only its creator may update it (new place, name typed later). A code already used by riders can't be claimed.
    if (r.trip ? r.trip.lead !== rid || r.trip.key !== key : r.riders.size > 0) return fail(409, 'code taken');
    const t = TripBody.safeParse(b);
    if (!t.success) return bad(t);
    // Lowering max never removes anyone already riding; it only stops new joins.
    if (!r.trip) count('rides');
    r.trip = { lat: t.data.lat, lon: t.data.lon, name: t.data.name, by: t.data.by, lead: rid, key, max: t.data.max ?? null };
    r.touched = now;
    store.save();
    return OK;
  }

  if (action === 'meet') {
    // Any rider in the crew may set or clear it; last write wins and reaches everyone in order over SSE.
    if (!x) return fail(403, 'join the ride first');
    if (now - x.lastSignal < 1000) return fail(429, 'slow down');
    if ((b as { clear?: unknown }).clear === true) r.meet = undefined;
    else {
      const m = MeetBody.safeParse(b);
      if (!m.success) return bad(m);
      r.meet = { lat: m.data.lat, lon: m.data.lon, label: m.data.label || 'Meet point', by: x.name, at: now };
    }
    x.lastSignal = now;
    emit(r, 'meet', r.meet ?? null);
    if (r.meet) count('meets');
    store.save();
    return OK;
  }

  if (action === 'leave') {
    if (x) {
      r.riders.delete(x.id);
      emit(r, 'leave', { id: x.id });
    }
    return OK;
  }

  const who = Who.safeParse(b);
  if (!who.success) return bad(who);
  const { name, color } = who.data;

  if (action === 'signal') {
    const sg = SignalBody.safeParse(b);
    if (!sg.success) return bad(sg);
    const kind = sg.data.kind;
    const text = kind === 'msg' ? sg.data.text : undefined;
    if (text === '') return fail(400, 'empty message');
    if (x && now - x.lastSignal < 1000) return fail(429, 'slow down');
    if (x) x.lastSignal = now;
    const s: Signal = { sid: crypto.randomUUID(), from: rid, name, color, kind, text, at: now };
    r.signals.push(s);
    count('signals');
    if (r.signals.length > LIMIT.signals) r.signals.shift();
    emit(r, 'signal', { sid: s.sid, from: s.from, name, color, kind, text, age: 0 });
    return OK;
  }

  const p = PosBody.safeParse(b);
  if (!p.success) return bad(p);
  const d = p.data;
  if (x) {
    // Out-of-order POSTs must not overwrite a newer fix. A record idle >30 s accepts anything,
    // so a client clock that jumped backwards can't wedge the rider.
    if (d.t <= x.t && now - x.seen < 30e3) return OK;
    if (now - x.seen < 900) return OK; // crude per-rider flood guard; clients post every ~3 s
  } else if (r.riders.size >= (rid === r.trip?.lead ? LIMIT.riders : (r.trip?.max ?? LIMIT.riders))) return fail(403, 'ride is full'); // the lead always fits
  const rec: Rider = {
    id: rid, key, name, color, lat: d.lat, lon: d.lon,
    acc: d.acc ?? null, heading: d.heading ?? null, speed: d.speed ?? null,
    rem: d.rem ?? null, eta: d.eta ?? null, bat: d.bat ?? null, t: d.t, seen: now, lastSignal: x?.lastSignal ?? 0,
  };
  if (!x) count('joins');
  r.riders.set(rec.id, rec);
  emit(r, 'rider', pub(rec, now));
  return OK;
}
