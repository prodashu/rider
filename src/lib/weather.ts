// Weather at the destination when you get there, plus sunset. Open-Meteo: keyless, free for non-commercial use, CC BY 4.0.
import { z } from 'zod';
import type { LngLat } from './geo.ts';

const nums = z.array(z.number().nullable());
const WxZ = z.object({
  hourly: z.object({ time: z.array(z.number()), temperature_2m: nums, precipitation_probability: nums }),
  daily: z.object({ sunrise: z.array(z.number()), sunset: z.array(z.number()) }),
});
export type WxData = z.infer<typeof WxZ>;
/** `sunset`: the one nearest arrival (unix s); `dark`: arriving between sunset and sunrise. */
export type Wx = { temp: number | null; rain: number | null; sunset: number | null; dark: boolean };

export function summarize(d: WxData, arrive: number): Wx {
  const h = d.hourly.time;
  const near = (t: number[]) => t.reduce((best, x, k) => (Math.abs(x - arrive) < Math.abs(t[best] - arrive) ? k : best), 0);
  const i = near(h);
  const { sunrise, sunset } = d.daily;
  const dark = !sunrise.some((r, k) => r <= arrive && arrive < sunset[k]);
  return {
    temp: h.length ? (d.hourly.temperature_2m[i] ?? null) : null,
    rain: h.length ? (d.hourly.precipitation_probability[i] ?? null) : null,
    sunset: sunset[near(sunset)] ?? null, // nearest: tonight's for a late arrival, not tomorrow's
    dark,
  };
}

export async function forecast(p: LngLat, signal?: AbortSignal): Promise<WxData> {
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${p[1].toFixed(3)}&longitude=${p[0].toFixed(3)}&hourly=temperature_2m,precipitation_probability&daily=sunrise,sunset&timeformat=unixtime&timezone=auto&forecast_days=3`;
  const res = await fetch(u, { signal });
  if (!res.ok) throw new Error(`Weather ${res.status}`);
  return WxZ.parse(await res.json());
}
