import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRoute, project, type LngLat } from '../src/lib/geo.ts';
import { query, rank, simplify, windowOf, type OsmEl } from '../src/lib/stops.ts';

// A road running east along lat 12.9 from lon 77.5, one point every ~108 m (0.001 deg).
const line = (n: number, wiggle = 0): LngLat[] => Array.from({ length: n }, (_, i) => [77.5 + i * 0.001, 12.9 + (i % 2) * wiggle]);
const node = (id: number, lon: number, lat: number, name?: string): OsmEl => ({ type: 'node', id, lon, lat, ...(name ? { tags: { name } } : {}) });

test('simplify: a straight road keeps only its ends; every dropped point stays within eps', () => {
  assert.equal(simplify(line(500), 150).length, 2);
  const zig = line(500, 0.003); // ~330 m wiggle
  const s = simplify(zig, 150);
  assert.ok(s.length > 2);
  for (const p of zig) {
    const d = Math.min(...s.slice(1).map((b, i) => project(p, s[i], b).d));
    assert.ok(d <= 150 + 1e-6, `${d} m off`);
  }
});

test('window: starts at the rider, ends 60 km on, whole segments', () => {
  const r = makeRoute(line(1000)); // ~108 km
  const w = windowOf(r, 10e3);
  assert.ok(w[0][0] <= r.coords[93][0]); // segment holding 10 km is included
  const len = makeRoute(w).length;
  assert.ok(len >= 60e3 && len < 60e3 + 300, `${len}`);
  assert.equal(windowOf(r, r.length).length, 2); // at the end: last segment only
});

test('query: lat,lon order, corridor radius, point cap on a worst-case route', () => {
  const q = query('fuel', line(20));
  assert.match(q, /\(around:1650,12\.90000,77\.50000,12\.90000,77\.51900\)/);
  const worst = query('fuel', line(5000, 0.01)); // zigzag every point: nothing simplifies at 150 m
  const pts = worst.match(/around:(\d+),([^)]*)/)!;
  assert.ok(pts[2].split(',').length / 2 <= 300);
  assert.ok(Number(pts[1]) > 1650); // eps grew, so the corridor widened with it
});

test('rank: ahead only, near the road only, nearest first, twin mappings merged', () => {
  const r = makeRoute(line(200)); // ~21 km
  const at = 5e3;
  const els: OsmEl[] = [
    node(1, 77.6, 12.9, 'Far pump'), // ~10.8 km along
    node(2, 77.52, 12.9, 'Behind'), // ~2.2 km, behind the rider
    node(3, 77.56, 12.95, 'Off road'), // ~5.5 km off the road
    node(4, 77.55, 12.901, 'HP'), // ~5.4 km along, 110 m off
    { type: 'way', id: 5, center: { lat: 12.9012, lon: 77.5502 }, tags: { name: 'HP' } }, // same pump as a way
    node(6, 77.58, 12.9), // no name
    { type: 'way', id: 7 }, // no position
  ];
  const out = rank(r, at, els, 'fuel');
  assert.deepEqual(out.map((s) => s.name), ['HP', 'Petrol pump', 'Far pump']);
  assert.ok(out[0].ahead > 0 && out[0].ahead < 1000 && out[0].off > 50 && out[0].off < 200);
  assert.deepEqual(rank(r, at, [], 'fuel'), []);
});
