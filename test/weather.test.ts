import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize, type WxData } from '../src/lib/weather.ts';

const H = 3600;
const d: WxData = {
  hourly: { time: [0, H, 2 * H, 3 * H], temperature_2m: [20, 22, null, 18], precipitation_probability: [0, 40, 10, null] },
  daily: { sunrise: [0.5 * H, 24.5 * H], sunset: [2.5 * H, 26.5 * H] },
};

test('weather: nearest hour, nearest sunset, dark after sunset', () => {
  assert.deepEqual(summarize(d, 1.2 * H), { temp: 22, rain: 40, sunset: 2.5 * H, dark: false });
  assert.deepEqual(summarize(d, 2.9 * H), { temp: 18, rain: null, sunset: 2.5 * H, dark: true }); // just after sunset: tonight's, not tomorrow's
  assert.equal(summarize(d, 0.1 * H).dark, true); // before sunrise
  assert.equal(summarize(d, 99 * H).sunset, 26.5 * H); // past the forecast: last known
});

test('weather: empty reply does not throw', () => {
  assert.deepEqual(summarize({ hourly: { time: [], temperature_2m: [], precipitation_probability: [] }, daily: { sunrise: [], sunset: [] } }, 0), { temp: null, rain: null, sunset: null, dark: true });
});
