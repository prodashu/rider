import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allowMiss, handle, subscribe, rooms, tripOf } from '../src/lib/rooms.ts';

const rider = { id: 'aman12345678', key: 'k'.repeat(24), name: '  Aman  ', color: '#4da3ff' };
const pos = (extra = {}) => ({ ...rider, lat: 12.97, lon: 77.59, acc: 8, heading: 90, speed: 10, rem: 5000, eta: 600, t: Date.now(), ...extra });

function listen(room: string) {
  const events: [string, any][] = [];
  const unsub = subscribe(room, (e, d) => events.push([e, d]))!;
  return { events, unsub };
}

test('snapshot, then rider broadcast without the secret key', () => {
  const { events, unsub } = listen('roomaaaa1');
  assert.equal(events[0][0], 'snapshot');
  assert.equal(handle('roomaaaa1', 'pos', pos()).status, 204);
  const [ev, data] = events[1];
  assert.equal(ev, 'rider');
  assert.equal(data.name, 'Aman');
  assert.equal(data.key, undefined);
  unsub();
});

test('wrong key cannot overwrite a rider', () => {
  handle('roomaaaa2', 'pos', pos());
  assert.equal(handle('roomaaaa2', 'pos', pos({ key: 'x'.repeat(24) })).status, 403);
  assert.equal(handle('roomaaaa2', 'leave', { id: rider.id, key: 'x'.repeat(24) }).status, 403);
});

test('older fix never overwrites a newer one', () => {
  const t = Date.now();
  handle('roomaaaa3', 'pos', pos({ t, lat: 13 }));
  handle('roomaaaa3', 'pos', pos({ t: t - 5000, lat: 12 }));
  assert.equal(rooms.get('roomaaaa3')!.riders.get(rider.id)!.lat, 13);
});

test('validation rejects junk at the trust boundary', () => {
  assert.equal(handle('BAD!', 'pos', pos()).status, 400);
  assert.equal(handle('roomaaaa4', 'pos', pos({ lat: 200 })).status, 400);
  assert.equal(handle('roomaaaa4', 'pos', pos({ color: 'red;x' })).status, 400);
  assert.equal(handle('roomaaaa4', 'pos', pos({ name: '   ' })).status, 400);
  assert.equal(handle('roomaaaa4', 'pos', pos({ id: '../etc' })).status, 400);
  assert.equal(handle('roomaaaa4', 'pos', null).status, 400);
  assert.equal(handle('roomaaaa4', 'nuke', pos()).status, 404);
  assert.equal(handle('roomaaaa4', 'signal', { ...rider, kind: 'party' }).status, 400);
});

test('signals broadcast, are replayed in the snapshot, and are rate limited', () => {
  handle('roomaaaa5', 'pos', pos());
  const { events, unsub } = listen('roomaaaa5');
  assert.equal(handle('roomaaaa5', 'signal', { ...rider, kind: 'wait' }).status, 204);
  assert.equal(events[1][0], 'signal');
  assert.equal(events[1][1].kind, 'wait');
  assert.equal(handle('roomaaaa5', 'signal', { ...rider, kind: 'help' }).status, 429);
  unsub();
  const late = listen('roomaaaa5');
  assert.equal(late.events[0][1].signals.length, 1);
  late.unsub();
});

test('custom message: text cleaned and capped, empty refused, broadcast like a signal', async () => {
  handle('roomaaaa9', 'pos', pos());
  const { events, unsub } = listen('roomaaaa9');
  assert.equal(handle('roomaaaa9', 'signal', { ...rider, kind: 'msg', text: '   ' }).status, 400);
  assert.equal(handle('roomaaaa9', 'signal', { ...rider, kind: 'msg' }).status, 400);
  assert.equal(handle('roomaaaa9', 'signal', { ...rider, kind: 'msg', text: `  Chai at\n the next   dhaba ${'x'.repeat(200)}` }).status, 204);
  const s = events.find(([e]) => e === 'signal')![1];
  assert.equal(s.kind, 'msg');
  assert.equal(s.text.length, 80);
  assert.ok(s.text.startsWith('Chai at the next dhaba x'));
  await new Promise((r) => setTimeout(r, 1010));
  assert.equal(handle('roomaaaa9', 'signal', { ...rider, kind: 'wait', text: 'ignored' }).status, 204);
  assert.equal(events.filter(([e]) => e === 'signal')[1][1].text, undefined);
  unsub();
});

test('leave removes the rider and tells the room', () => {
  handle('roomaaaa6', 'pos', pos());
  const { events, unsub } = listen('roomaaaa6');
  assert.equal(handle('roomaaaa6', 'leave', rider).status, 204);
  assert.deepEqual(events[1], ['leave', { id: rider.id }]);
  assert.equal(rooms.get('roomaaaa6')!.riders.size, 0);
  unsub();
});

test('share code: first claim wins, creator may retry, key never leaks, lookup never creates', () => {
  const trip = { id: rider.id, key: rider.key, lat: 12.93574, lon: 77.62408, name: ' Koramangala ', by: 'Vaibhav' };
  assert.equal(handle('codeaa', 'trip', { ...trip, by: '' }).status, 204);
  assert.equal(handle('codeaa', 'trip', trip).status, 204); // creator updates (name typed later)
  assert.equal(handle('codeaa', 'trip', { ...trip, id: 'vaibhav12345', name: 'Elsewhere' }).status, 409);
  assert.deepEqual(tripOf('codeaa'), { lat: 12.93574, lon: 77.62408, name: 'Koramangala', by: 'Vaibhav', lead: rider.id, max: null, riders: 0 });
  assert.equal(tripOf('nosuch'), null);
  assert.equal(rooms.has('nosuch'), false);
  handle('codebb', 'pos', pos());
  assert.equal(handle('codebb', 'trip', { ...trip, id: 'vaibhav12345' }).status, 409);
  assert.equal(handle('codecc', 'trip', { ...trip, lat: 300 }).status, 400);
});

test('guessing unused codes is rate-limited per client', () => {
  const now = Date.now();
  let ok = 0;
  for (let i = 0; i < 25; i++) if (allowMiss('1.2.3.4', now)) ok++;
  assert.equal(ok, 20);
  assert.equal(allowMiss('5.6.7.8', now), true);
  assert.equal(allowMiss('1.2.3.4', now + 10 * 60e3 + 1), true);
});

test('meet point: members only, broadcast, in the snapshot, clearable, rate limited', () => {
  const room = 'meetroom1';
  const spot = { lat: 12.95, lon: 77.61, label: '  Chai   point ' };
  assert.equal(handle(room, 'meet', { ...rider, ...spot }).status, 403); // not riding in this room yet
  handle(room, 'pos', pos());
  const { events, unsub } = listen(room);
  assert.equal(events[0][1].meet, null);
  assert.equal(handle(room, 'meet', { ...rider, ...spot, lat: 300 }).status, 400);
  assert.equal(handle(room, 'meet', { ...rider, ...spot }).status, 204);
  const [ev, m] = events.at(-1)!;
  assert.equal(ev, 'meet');
  assert.deepEqual({ lat: m.lat, lon: m.lon, label: m.label, by: m.by }, { lat: 12.95, lon: 77.61, label: 'Chai point', by: 'Aman' });
  assert.equal(handle(room, 'meet', { ...rider, clear: true }).status, 429); // one write per second
  unsub();
  const late = listen(room);
  assert.equal(late.events[0][1].meet.label, 'Chai point');
  late.unsub();
  rooms.get(room)!.riders.get(rider.id)!.lastSignal = 0;
  const again = listen(room);
  assert.equal(handle(room, 'meet', { ...rider, clear: true }).status, 204);
  assert.deepEqual(again.events.at(-1), ['meet', null]);
  again.unsub();
});

test('battery rides along with position, validated', () => {
  const room = 'batroom01';
  const { events, unsub } = listen(room);
  assert.equal(handle(room, 'pos', pos({ bat: 101 })).status, 400);
  assert.equal(handle(room, 'pos', pos({ bat: 14 })).status, 204);
  assert.equal(events.at(-1)![1].bat, 14);
  unsub();
});

test('crew limit: lead sets and changes it, extras refused, lead always fits, others cannot change it', () => {
  const lead = { ...rider, id: 'lead12345678', key: 'l'.repeat(24) };
  const trip = { ...lead, lat: 12.3, lon: 75.6, name: 'Coorg', by: 'Ashu' };
  const mate = (n: number) => pos({ id: `mate${n}`.padEnd(12, '0'), key: `${n}`.repeat(24) });
  assert.equal(handle('maxroom1', 'trip', { ...trip, max: 1 }).status, 400); // a crew is at least 2
  assert.equal(handle('maxroom1', 'trip', { ...trip, max: 2.5 }).status, 400);
  assert.equal(handle('maxroom1', 'trip', { ...trip, max: 2 }).status, 204);
  assert.equal(tripOf('maxroom1')!.max, 2);
  assert.equal(handle('maxroom1', 'pos', mate(1)).status, 204);
  assert.equal(handle('maxroom1', 'pos', mate(2)).status, 204);
  assert.equal(handle('maxroom1', 'pos', mate(3)).status, 403); // full
  assert.equal(tripOf('maxroom1')!.riders, 2);
  assert.equal(handle('maxroom1', 'pos', pos({ id: lead.id, key: lead.key })).status, 204); // the lead is never locked out
  assert.equal(handle('maxroom1', 'pos', mate(1)).status, 204); // members already in keep updating
  assert.equal(handle('maxroom1', 'trip', { ...mate(1), lat: 12.3, lon: 75.6, name: 'Coorg', max: 10 }).status, 409); // only the lead
  assert.equal(handle('maxroom1', 'trip', { ...trip, max: 5 }).status, 204);
  assert.equal(handle('maxroom1', 'pos', mate(3)).status, 204);
  assert.equal(handle('maxroom1', 'trip', { ...trip, max: null }).status, 204); // no limit again
  assert.equal(tripOf('maxroom1')!.max, null);
});
