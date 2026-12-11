import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decode, makeRoute, snap, track, progress, pointAt, fmtDist, sayDist, fmtDur, dist, type LngLat, type Track } from '../src/lib/geo.ts';

const near = (a: number, b: number, tol: number) => assert.ok(Math.abs(a - b) <= tol, `${a} not within ${tol} of ${b}`);

test('decode: Google reference polyline (precision 5)', () => {
  const pts = decode('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5);
  assert.deepEqual(pts, [[-120.2, 38.5], [-120.95, 40.7], [-126.453, 43.252]]);
});

test('decode: real Valhalla shape (precision 6) lands in Bengaluru', () => {
  const [p] = decode('ipszWetc_sCwAWWpAeBbG');
  near(p[1], 13.03, 0.05);
  near(p[0], 77.6, 0.05);
});

// Worst case: road goes 2 km east, then comes back west on a parallel road 20 m north.
const M = (6371008.8 * Math.PI) / 180; // metres per degree on dist()'s sphere
const lat0 = 12.9, dLat20 = 20 / M;
const east = (m: number, north = 0): LngLat => [77.6 + m / (Math.cos((lat0 * Math.PI) / 180) * M), lat0 + north];
const loop = makeRoute([east(0), east(2000), east(2000, dLat20), east(0, dLat20)]);

test('snap: full scan picks the nearer return leg (why windowing is needed)', () => {
  const s = snap(loop, east(500, (15 / 20) * dLat20));
  assert.ok(s.along > 2000, `full scan along=${s.along}`);
});

test('track: forward window keeps rider on the outbound leg next to the return leg', () => {
  const st: Track = { t: 1000, along: 450, bad: 0 };
  const out = track(loop, st, { p: east(500, (15 / 20) * dLat20), t: 2000, acc: 5, speed: 12, heading: 90 });
  near(out.along, 500, 5);
  assert.equal(out.off, false);
});

test('track: off-route only after 3 consecutive bad fixes', () => {
  let st: Track = { t: 0, along: 500, bad: 0 };
  const far = { p: east(600, 300 / M), acc: 5, speed: 10, heading: 0 };
  st = track(loop, st, { ...far, t: 1000 });
  assert.equal(st.off, false);
  st = track(loop, st, { ...far, t: 2000 });
  assert.equal(st.off, false);
  st = track(loop, st, { ...far, t: 3000 });
  assert.equal(st.off, true);
  near(st.along, 500, 0.001); // last good position kept while off
});

test('track: one bad fix then back on route resets the counter', () => {
  let st: Track = { t: 0, along: 500, bad: 0 };
  st = track(loop, st, { p: east(550, 300 / M), t: 1000, acc: 5, speed: 10, heading: 0 });
  assert.equal(st.bad, 1);
  st = track(loop, st, { p: east(600), t: 2000, acc: 5, speed: 10, heading: 90 });
  assert.equal(st.bad, 0);
  near(st.along, 600, 2);
});

test('track: ignores fixes with accuracy worse than 50 m', () => {
  const st: Track = { t: 0, along: 100, bad: 0 };
  assert.equal(track(loop, st, { p: east(1500), t: 1000, acc: 80, speed: 10, heading: 0 }), st);
});

test('progress: remaining, eta and next maneuver', () => {
  const r = makeRoute([east(0), east(1000), east(2000)], [
    { type: 1, instruction: 'Start', begin_shape_index: 0 },
    { type: 15, instruction: 'Turn left', begin_shape_index: 1 },
    { type: 4, instruction: 'Arrive', begin_shape_index: 2 },
  ], 200);
  const p = progress(r, 400);
  near(p.remaining, 1600, 1);
  near(p.eta, 160, 1);
  assert.equal(p.next, 1);
  near(p.toNext, 600, 1);
  assert.equal(progress(r, 1500).next, 2);
  assert.equal(progress(r, r.length).next, -1);
});

test('pointAt: interpolates and clamps', () => {
  near(dist(pointAt(loop, 1000).p, east(1000)), 0, 1);
  near(pointAt(loop, 1000).heading, 90, 1);
  near(dist(pointAt(loop, -50).p, east(0)), 0, 0.01);
  near(dist(pointAt(loop, 1e9).p, east(0, dLat20)), 0, 0.01);
});

test('makeRoute: single point does not break snap', () => {
  const r = makeRoute([east(0)]);
  assert.equal(r.length, 0);
  assert.equal(snap(r, east(10)).along, 0);
});

test('format helpers', () => {
  assert.equal(fmtDist(42), '40 m');
  assert.equal(fmtDist(975), '1.0 km');
  assert.equal(fmtDist(2440), '2.4 km');
  assert.equal(fmtDist(12345), '12 km');
  assert.equal(sayDist(320), '300 meters');
  assert.equal(sayDist(1000), '1 kilometer');
  assert.equal(sayDist(2440), '2.4 kilometers');
  assert.equal(fmtDur(20), '<1 min');
  assert.equal(fmtDur(32 * 60), '32 min');
  assert.equal(fmtDur(65 * 60), '1 h 05');
});
