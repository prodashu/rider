'use client';

import { useEffect, useRef, useState } from 'react';
import { CircleNotch, Flag, ForkKnife, GasPump, Hospital, MapPinArea, Money, Toilet, Wrench, X, type Icon } from '@phosphor-icons/react';
import { Marker } from 'react-map-gl/maplibre';
import { fmtDist, type LngLat, type Route } from '@/lib/geo';
import { findStops, STOP_KINDS, STOPS, type Stop, type StopKind } from '@/lib/stops';
import { btn } from './ui';

const ICON: Record<StopKind, Icon> = { fuel: GasPump, food: ForkKnife, mechanic: Wrench, hospital: Hospital, atm: Money, toilets: Toilet };

/** Last search: `at` is how far along the route the rider was, so `ahead` stays true as they ride on. */
export type Found = { kind: StopKind; at: number; stops: Stop[] };

/** Round map button + panel: pick a kind, see the nearest ahead, fly to one or make it the meet point. */
export function StopsButton({ route, along, found, onFound, onFly, onMeet }: {
  route: Route | null;
  along: number;
  found: Found | null;
  onFound: (f: Found | null) => void;
  onFly: (p: LngLat) => void;
  onMeet: (s: Stop) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<{ kind: StopKind; busy: boolean; error: boolean } | null>(null);
  const [meeting, setMeeting] = useState<string | null>(null);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, [open]);

  const search = async (kind: StopKind) => {
    ctl.current?.abort(); // a newer tap wins; the old reply is dropped
    if (found?.kind === kind && !state?.error) return (setState(null), onFound(null)); // tap the active chip again: clear
    if (!route) return;
    const c = (ctl.current = new AbortController());
    setState({ kind, busy: true, error: false });
    try {
      const stops = await findStops(kind, route, along, c.signal);
      if (c.signal.aborted) return;
      onFound({ kind, at: along, stops });
      setState({ kind, busy: false, error: false });
    } catch {
      if (c.signal.aborted) return;
      onFound(null);
      setState({ kind, busy: false, error: true });
    }
  };

  const meet = async (s: Stop) => {
    if (meeting) return; // double tap
    setMeeting(s.id);
    try {
      if (await onMeet(s)) setOpen(false);
    } finally {
      setMeeting(null);
    }
  };

  const list = found ? found.stops.map((s) => ({ ...s, ahead: s.ahead - (along - found.at) })).filter((s) => s.ahead > -100) : [];
  const active = state?.kind ?? found?.kind;

  return (
    <div className="relative">
      <button aria-label="Stops along the route" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={`${btn.round} ${open || found ? 'text-blue' : ''}`}>
        <MapPinArea size={22} />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden />
          <div role="dialog" aria-label="Stops along the route" className="absolute bottom-0 right-14 z-50 flex max-h-[min(520px,70dvh)] w-[288px] flex-col rounded-2xl bg-surface p-4 text-ink shadow-e2">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[16px] font-medium">Stops ahead</h2>
              <button aria-label="Close" onClick={() => setOpen(false)} className="-mr-2 grid size-9 place-items-center rounded-full text-mute hover:bg-sunk">
                <X size={18} />
              </button>
            </div>
            {!route ? (
              <p className="text-[14px] text-mute">Stops show once the route has loaded.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  {STOP_KINDS.map((k) => {
                    const I = ICON[k];
                    const on = active === k;
                    return (
                      <button
                        key={k}
                        aria-pressed={on}
                        onClick={() => search(k)}
                        className={`flex h-9 items-center gap-1.5 rounded-full border px-3 text-[14px] transition ${on ? 'border-blue bg-blue-soft font-medium text-blue' : 'border-line text-ink hover:bg-sunk'}`}
                      >
                        <I size={16} /> {STOPS[k].label}
                      </button>
                    );
                  })}
                </div>
                <div className="-mx-2 mt-3 min-h-0 overflow-y-auto" aria-live="polite">
                  {state?.busy ? (
                    <p className="flex items-center gap-2 px-2 py-3 text-[14px] text-mute">
                      <CircleNotch size={16} className="animate-spin" /> Looking along the next 60 km…
                    </p>
                  ) : state?.error ? (
                    <p className="px-2 py-3 text-[14px] text-bad">
                      Couldn&apos;t load stops. <button onClick={() => search(state.kind)} className="font-medium underline">Try again</button>
                    </p>
                  ) : found && !list.length ? (
                    <p className="px-2 py-3 text-[14px] text-mute">None near the road in the next 60 km.</p>
                  ) : (
                    list.map((s) => (
                      <div key={s.id} className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-sunk">
                        <button onClick={() => { onFly(s.p); setOpen(false); }} className="min-w-0 flex-1 py-1 text-left">
                          <span className="block truncate text-[15px]">{s.name}</span>
                          <span className="block text-[13px] text-mute">
                            {s.ahead < 50 ? 'Here' : `${fmtDist(s.ahead)} ahead`} · {s.off < 50 ? 'on the road' : `${fmtDist(s.off)} off road`}
                          </span>
                        </button>
                        <button
                          disabled={!!meeting}
                          onClick={() => meet(s)}
                          aria-label={`Meet at ${s.name}`}
                          className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-sunk px-3 text-[13px] font-medium text-blue disabled:text-mute"
                        >
                          {meeting === s.id ? <CircleNotch size={14} className="animate-spin" /> : <Flag size={14} />} Meet
                        </button>
                      </div>
                    ))
                  )}
                </div>
                <p className="mt-2 text-[11px] text-mute">Places from © OpenStreetMap contributors</p>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Pins for the last search; rendered inside the map. */
export function StopPins({ found }: { found: Found | null }) {
  if (!found) return null;
  const I = ICON[found.kind];
  return found.stops.map((s) => (
    <Marker key={s.id} longitude={s.p[0]} latitude={s.p[1]} anchor="bottom">
      <span title={s.name} className="grid size-8 place-items-center rounded-full border-2 border-white bg-[#e8710a] text-white shadow-e1">
        <I size={16} weight="fill" />
      </span>
    </Marker>
  ));
}
