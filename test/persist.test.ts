import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('persist: missing gives fallback, save round-trips, corrupt file is kept aside', async () => {
  const d = mkdtempSync(join(tmpdir(), 'herebro-'));
  process.env.DATA_DIR = d;
  const { load, saver } = await import('../src/lib/persist.ts');
  assert.deepEqual(load('x.json', { n: 0 }), { n: 0 });
  const data = { n: 7 };
  saver('x.json', () => data).flush();
  assert.deepEqual(load('x.json', { n: 0 }), { n: 7 });
  assert.equal(existsSync(join(d, 'x.json.tmp')), false);
  writeFileSync(join(d, 'x.json'), '{"n": 7, oops');
  assert.deepEqual(load('x.json', { n: 0 }), { n: 0 });
  assert.equal(readFileSync(join(d, 'x.json.bad'), 'utf8'), '{"n": 7, oops');
  delete process.env.DATA_DIR;
});
