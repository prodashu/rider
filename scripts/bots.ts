// Demo crew: two bots ride the real route and post to a live ride, so one person can see Saath work.
// Usage: npm run bots -- "<ride link>" [startLat,startLon]
import { decode, makeRoute, pointAt, progress } from '../src/lib/geo.ts';

const link = new URL(process.argv[2] ?? '');
const room = link.pathname.split('/').pop()!;
const [dLat, dLon] = (link.searchParams.get('to') ?? '').split(',').map(Number);
const [sLat, sLon] = (process.argv[3] ?? link.searchParams.get('sim') ?? '13.0358,77.5970').split(',').map(Number);
if (!room || !Number.isFinite(dLat) || !Number.isFinite(sLat)) throw new Error('Pass the full ride link (with ?to=lat,lon).');

const res = await fetch('https://valhalla1.openstreetmap.de/route', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ locations: [{ lat: sLat, lon: sLon }, { lat: dLat, lon: dLon }], costing: 'motorcycle' }),
});
const j = await res.json();
if (!res.ok) throw new Error(`Valhalla: ${j.error ?? res.status}`);
const leg = j.trip.legs[0];
const route = makeRoute(decode(leg.shape), leg.maneuvers, j.trip.summary.time);
console.log(`route ${(route.length / 1000).toFixed(1)} km`);

const id = () => Math.random().toString(36).slice(2, 14).padEnd(12, 'x');
const bots = [
  { id: id(), key: id() + id(), name: 'Vaibhav', color: '#4da3ff', along: 2600, v: 13 },
  { id: id(), key: id() + id(), name: 'Aman', color: '#ff5c9d', along: -900, v: 10 },
];

const post = (b: (typeof bots)[number], action: string, extra: object) =>
  fetch(`${link.origin}/api/rooms/${room}/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: b.id, key: b.key, name: b.name, color: b.color, ...extra }),
  }).then((r) => r.ok || console.error(action, b.name, r.status));

let tick = 0;
setInterval(() => {
  tick++;
  for (const b of bots) {
    b.along = Math.min(b.along + b.v * 2, route.length);
    const along = Math.max(b.along, 0);
    const { p, heading } = pointAt(route, along);
    const pr = progress(route, along);
    // the trailing bot starts behind the route start: report the extra distance it still has to cover
    const rem = pr.remaining + Math.max(-b.along, 0);
    void post(b, 'pos', {
      lat: p[1], lon: p[0], acc: 6, heading: Math.round(heading) % 360, speed: b.along >= route.length ? 0 : b.v,
      rem: Math.round(rem), eta: Math.round(pr.eta + Math.max(-b.along, 0) / b.v), t: Date.now(),
    });
  }
  if (tick === 8) void post(bots[1], 'signal', { kind: 'wait' });
  if (tick === 10) void post(bots[0], 'signal', { kind: 'ok' });
}, 2000);

process.on('SIGINT', async () => {
  await Promise.all(bots.map((b) => post(b, 'leave', {})));
  process.exit(0);
});
