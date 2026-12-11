'use client';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CarProfile, CloudRain, GlobeHemisphereEast, MapTrifold, Mountains, Stack, X, type Icon } from '@phosphor-icons/react';
import { useMap } from 'react-map-gl/maplibre';
import { z } from 'zod';
import { MAP_KINDS, TRAFFIC, type MapKind } from '@/lib/map-style';
import { btn } from './ui';

// One saved choice of map type and overlays for every map on this device (plan and ride).
const KEY = 'herebro:map';
const PrefsZ = z.object({
  kind: z.enum(['map', 'satellite', 'terrain']).catch('map'),
  rain: z.boolean().catch(false),
  traffic: z.boolean().catch(false),
  northUp: z.boolean().catch(false),
});
export type MapPrefs = z.infer<typeof PrefsZ>;
const subs = new Set<() => void>();
let mem = ''; // used when storage is blocked, so the switches still work until reload
const read = () => {
  try {
    return localStorage.getItem(KEY) ?? mem;
  } catch {
    return mem;
  }
};

export function useMapPrefs() {
  const raw = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), read, () => '');
  const prefs = useMemo(() => {
    try {
      return PrefsZ.parse(JSON.parse(raw || '{}'));
    } catch {
      return PrefsZ.parse({});
    }
  }, [raw]);
  const set = (p: Partial<MapPrefs>) => {
    mem = JSON.stringify({ ...prefs, ...p });
    try {
      localStorage.setItem(KEY, mem);
    } catch {
      /* storage blocked: mem keeps it for this visit */
    }
    subs.forEach((f) => f());
  };
  return [prefs, set] as const;
}

// RainViewer free API: past radar frames every 10 min, zoom capped at 7, credit required.
const RadarZ = z.object({ host: z.string().startsWith('https://'), radar: z.object({ past: z.array(z.object({ path: z.string() })) }) });
export function useRadar(on: boolean) {
  const [r, setR] = useState<{ url: string | null; error: boolean }>({ url: null, error: false });
  useEffect(() => {
    if (!on) return;
    let live = true;
    const load = () =>
      fetch('https://api.rainviewer.com/public/weather-maps.json')
        .then((res) => {
          if (!res.ok) throw new Error(`radar HTTP ${res.status}`);
          return res.json();
        })
        .then((j) => {
          const d = RadarZ.parse(j);
          const f = d.radar.past.at(-1);
          if (!f) throw new Error('no radar frame');
          if (live) setR({ url: `${d.host}${f.path}/256/{z}/{x}/{y}/2/1_1.png`, error: false });
        })
        .catch(() => live && setR((o) => ({ ...o, error: true })));
    void load();
    const t = setInterval(load, 10 * 60e3);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [on]);
  return on ? r : { url: null, error: false };
}

const KIND: Record<MapKind, { label: string; icon: Icon }> = {
  map: { label: 'Default', icon: MapTrifold },
  satellite: { label: 'Satellite', icon: GlobeHemisphereEast },
  terrain: { label: 'Terrain', icon: Mountains },
};

/** Round "layers" button; the panel opens to its left. */
export function LayersButton({ prefs, set, radarError }: { prefs: MapPrefs; set: (p: Partial<MapPrefs>) => void; radarError: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);
  const tile = (on: boolean) => `grid place-items-center rounded-xl border-2 transition ${on ? 'border-blue bg-blue-soft text-blue' : 'border-line bg-sunk text-mute'}`;
  return (
    <div className="relative">
      <button aria-label="Map layers" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${btn.round} ${open ? 'text-blue' : ''}`}>
        <Stack size={22} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden />
          <div role="dialog" aria-label="Map layers" className="absolute bottom-0 right-14 z-50 w-[272px] rounded-2xl bg-surface p-4 text-ink shadow-e2">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[16px] font-medium">Map type</h2>
              <button aria-label="Close" onClick={() => setOpen(false)} className="-mr-2 grid size-9 place-items-center rounded-full text-mute hover:bg-sunk">
                <X size={18} />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {MAP_KINDS.map((k) => {
                const { label, icon: I } = KIND[k];
                const on = prefs.kind === k;
                return (
                  <button key={k} aria-pressed={on} onClick={() => set({ kind: k })} className="flex flex-col items-center gap-1.5 rounded-xl py-1 text-[13px]">
                    <span className={`${tile(on)} size-14`}>
                      <I size={26} />
                    </span>
                    <span className={on ? 'font-medium text-blue' : ''}>{label}</span>
                  </button>
                );
              })}
            </div>
            <h2 className="mb-2 mt-4 text-[16px] font-medium">Map details</h2>
            <button aria-pressed={prefs.rain} onClick={() => set({ rain: !prefs.rain })} className="flex min-h-12 w-full items-center gap-3 rounded-xl text-left">
              <span className={`${tile(prefs.rain)} size-11 shrink-0`}>
                <CloudRain size={22} />
              </span>
              <span className="min-w-0">
                <span className={`block text-[14px] ${prefs.rain ? 'font-medium text-blue' : ''}`}>Rain radar</span>
                <span className={`block text-[12px] ${radarError ? 'text-bad' : 'text-mute'}`}>
                  {radarError ? "Radar didn't load. Try again later." : 'Rain now, refreshed every 10 min'}
                </span>
              </span>
            </button>
            {TRAFFIC && (
              <button aria-pressed={prefs.traffic} onClick={() => set({ traffic: !prefs.traffic })} className="mt-2 flex min-h-12 w-full items-center gap-3 rounded-xl text-left">
                <span className={`${tile(prefs.traffic)} size-11 shrink-0`}>
                  <CarProfile size={22} />
                </span>
                <span className="min-w-0">
                  <span className={`block text-[14px] ${prefs.traffic ? 'font-medium text-blue' : ''}`}>Traffic</span>
                  <span className="block text-[12px] text-mute">Live road speeds</span>
                </span>
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Compass. With `onToggle` (riding) it always shows and switches heading-up / north-up;
 * without it (planning) it shows only while the map is turned, and a tap points north again.
 */
export function Compass({ northUp, onToggle }: { northUp?: boolean; onToggle?: () => void }) {
  const map = useMap().default;
  const sub = useCallback(
    (f: () => void) => {
      map?.on('rotate', f);
      return () => void map?.off('rotate', f);
    },
    [map],
  );
  const bearing = useSyncExternalStore(sub, () => Math.round(map?.getBearing() ?? 0), () => 0);
  if (!onToggle && !bearing) return null;
  return (
    <button
      aria-label={onToggle ? 'North up' : 'Point the map north'}
      aria-pressed={onToggle ? !!northUp : undefined}
      onClick={onToggle ?? (() => map?.easeTo({ bearing: 0, pitch: 0, duration: 500 }))}
      className={btn.round}
    >
      <svg viewBox="0 0 24 24" className="size-7" style={{ transform: `rotate(${-bearing}deg)` }} aria-hidden>
        <path d="M12 2.5 15.5 12h-7z" fill="#ea4335" />
        <path d="M12 21.5 8.5 12h7z" fill="currentColor" className="text-mute" />
      </svg>
    </button>
  );
}
