import { test } from 'node:test';
import assert from 'node:assert/strict';
import { merge, type Hit } from '../src/lib/places.ts';
import type { LngLat } from '../src/lib/geo.ts';

const BLR: LngLat = [77.5946, 12.9716];
const hit = (id: string, name: string, p: LngLat, prom = 4, sub = id): Hit => ({ id, name, sub, p, prom });
const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

test('exact name beats a longer, nearer name', () => {
  const out = merge('munnar', BLR, [hit('museum', 'Munnar Tea Museum', [77.06, 10.09], 6), hit('town', 'Munnar', [77.06, 10.09], 3)]);
  assert.equal(out[0].id, 'town');
});

test('same tier: nearer wins at equal prominence', () => {
  const out = merge('nandi hills', BLR, [hit('kenya', 'Nandi Hills', [35.18, 0.1]), hit('india', 'Nandi Hills', [77.68, 13.37])]);
  assert.deepEqual(ids(out), ['india', 'kenya']);
});

test('later-word prefix ranks above a mid-word match', () => {
  const out = merge('falls', BLR, [hit('mid', 'Waterfalls Road', BLR), hit('word', 'Jog Falls', [74.81, 14.23])]);
  assert.deepEqual(ids(out), ['word', 'mid']);
});

test('dedupe: one name inside the other under 3 km is one place; far apart stays two', () => {
  const kodagu: LngLat = [75.74, 12.42];
  const out = merge('kodagu', BLR, [
    hit('wp', 'Kodagu district', kodagu),
    hit('gn', 'Kodagu', [75.75, 12.42], 5),
    hit('far', 'Kodagu', [76.5, 12.0], 1),
  ]);
  assert.deepEqual(ids(out), ['gn', 'far']);
});

test('accents, dashes and case normalise', () => {
  const out = merge('JOG-falls', BLR, [hit('a', 'Jóg Falls', [74.81, 14.23])]);
  assert.equal(out.length, 1);
});

test('worst case: empty input, empty names, cap at max', () => {
  assert.deepEqual(merge('x', BLR, []), []);
  const many = Array.from({ length: 500 }, (_, i) => hit(`h${i}`, `Place ${i}`, [70 + i / 20, 10 + i / 50]));
  const out = merge('place', BLR, [hit('blank', ' ,-. ', BLR, 99), ...many]);
  assert.equal(out.length, 6);
  assert.ok(!ids(out).includes('blank'));
  assert.deepEqual(Object.keys(out[0]).sort(), ['id', 'name', 'p', 'sub']);
});

test('a redirect alias that matches exactly ranks first', () => {
  const out = merge('coorg', BLR, [hit('state', 'Coorg State', [75.8, 12.4]), { ...hit('kodagu', 'Kodagu district', [75.74, 12.42]), alias: 'Coorg' }]);
  assert.equal(out[0].id, 'kodagu');
  assert.ok(!('alias' in out[0]));
});

test('same name and same area line is one row, even far apart', () => {
  const a = { ...hit('a', 'Kudremukh', [75.25, 13.13], 3), sub: 'Chikkamagaluru, Karnataka' };
  const b = { ...hit('b', 'Kudremukh', [75.4, 13.3], 2), sub: 'Chikkamagaluru, Karnataka' };
  const c = { ...hit('c', 'Kudremukh', [75.4, 13.3], 1), sub: 'National park' };
  assert.deepEqual(ids(merge('kudremukh', BLR, [a, b, c])), ['a', 'c']);
});
