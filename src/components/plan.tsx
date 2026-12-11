'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import type { MapRef } from 'react-map-gl/maplibre';
import { ArrowLeft, Check, CircleNotch, ClockCounterClockwise, CloudSun, Copy, GpsFix, MagnifyingGlass, MapPin, Motorcycle, NavigationArrow, PencilSimple, QrCode, ShareNetwork, X } from '@phosphor-icons/react';
import { decode, fmtDist, fmtDur, type LngLat } from '@/lib/geo';
import { nominatim, PlaceZ, searchPlaces, type Place } from '@/lib/places';
import { claimTrip, fmtCode, newCode, parseSim, tripPath, valhalla, type Ride, type Trip, type ValhallaTrip } from '@/lib/ride';
import { CodeInput } from './code-input';
import { begin, useMe } from './me';
import { BaseMap, DestPin, MeDot, RouteLine } from './ride-map';
import { Compass, LayersButton, useMapPrefs, useRadar } from './map-layers';
import { forecast, summarize } from '@/lib/weather';
import { MapProvider } from 'react-map-gl/maplibre';
import { CodeText, EyeToggle } from './code-text';
import { Consent } from './consent';
import { QrDialog } from './qr';
import { RideView } from './ride-view';
import { Avatar, btn, Field, LimitStepper, Mark, Sheet } from './ui';

const BLR: LngLat = [77.5946, 12.9716];
type Preview = { state: 'busy' | 'noloc' | 'error' } | { state: 'ok'; coords: LngLat[]; time: number; length: number };

// Storage can hold old or hand-edited values: parse, never trust.
const RECENT = 'saath:recent';
function readRecent(): Place[] {
  try {
    const v = z.array(z.unknown()).catch([]).parse(JSON.parse(localStorage.getItem(RECENT) ?? '[]'));
    return v.flatMap((x) => PlaceZ.safeParse(x).data ?? []).slice(0, 5);
  } catch {
    return []; // private mode or a corrupt value
  }
}

// The place being planned, so a refresh keeps it. Per tab; cleared by the X or by starting the ride.
const DRAFT = 'saath:draft';
const DraftZ = z.object({ dest: PlaceZ, room: z.string().regex(/^[a-z0-9]{4,16}$/), ok: z.boolean(), max: z.int().min(2).max(40).nullable() });
type Draft = z.infer<typeof DraftZ>;
function readDraft(): Draft | null {
  try {
    return DraftZ.safeParse(JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null')).data ?? null;
  } catch {
    return null;
  }
}
function writeDraft(d: Draft | null) {
  try {
    if (d) sessionStorage.setItem(DRAFT, JSON.stringify(d));
    else sessionStorage.removeItem(DRAFT);
  } catch {
    /* storage blocked: a refresh starts over */
  }
}

// Stable reference, so TanStack Query decodes the polyline once per answer, not on every render.
const toPreview = (t: ValhallaTrip) => ({ coords: decode(t.legs[0].shape), time: t.summary.time, length: t.summary.length * 1000 });

export function Planner() {
  const [me, setMe] = useMe();
  const [mp, setMp] = useMapPrefs();
  const radar = useRadar(mp.rain);
  const [ride, setRide] = useState<Ride | null>(null);
  const map = useRef<MapRef>(null);
  const sheet = useRef<HTMLElement>(null);
  const [sheetH, setSheetH] = useState(0);
  const [here, setHere] = useState<LngLat | null>(() =>
    typeof window === 'undefined' ? null : (parseSim(new URLSearchParams(location.search))?.start ?? null),
  );
  const [locating, setLocating] = useState(false);
  const [dest, setDest] = useState<Place | null>(null);
  const [noLoc, setNoLoc] = useState(false); // location refused or not yet allowed
  const [code, setCode] = useState<{ room: string; ok: boolean } | null>(null);
  const [editName, setEditName] = useState(false);
  const [qr, setQr] = useState(false);
  const [max, setMax] = useState<number | null>(null);
  const [recent, setRecent] = useState<Place[]>(() => (typeof window === 'undefined' ? [] : readRecent()));

  // search
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState<{ text: string; near: LngLat }>({ text: '', near: BLR });
  const input = useRef<HTMLInputElement>(null);

  // Debounced: Photon is fair-use. Only while the search is open, so picking or restoring a place never searches.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => {
      const c = map.current?.getCenter();
      setSearch({ text: q.trim(), near: here ?? (c ? [c.lng, c.lat] : BLR) });
    }, 350);
    return () => clearTimeout(t);
  }, [q, here, open]);
  const places = useQuery({
    queryKey: ['places', search.text.toLowerCase(), search.near.map((n) => n.toFixed(1))],
    queryFn: ({ signal }) => searchPlaces(search.text, search.near, signal),
    enabled: search.text.length >= 3,
    staleTime: (q) => (q.state.data?.full === false ? 60e3 : Infinity), // a backup-only answer is retried once Photon may be back
    placeholderData: keepPreviousData, // keep the last list on screen while the next one loads
  });
  const [asked, setAsked] = useState<{ text: string; near: LngLat } | null>(null); // Enter pressed while Photon is down
  const backup = useQuery({
    queryKey: ['nominatim', asked?.text.toLowerCase(), asked?.near.map((n) => n.toFixed(1))],
    queryFn: ({ signal }) => nominatim(asked!.text, asked!.near, signal),
    enabled: !!asked,
    staleTime: Infinity,
  });
  const backupOn = asked?.text === q.trim() && (places.isError || places.data?.full === false);
  const found = backupOn ? backup.data : places.data?.items;
  const askAll = () => setAsked({ text: q.trim(), near: search.near });

  const route = useQuery({
    queryKey: ['route', here, dest?.p],
    queryFn: ({ signal }) => valhalla({ lon: here![0], lat: here![1] }, dest!.p, signal),
    enabled: !!here && !!dest,
    staleTime: 10 * 60e3,
    select: toPreview,
  });
  const preview: Preview | null = !dest
    ? null
    : route.data
      ? { state: 'ok', ...route.data }
      : route.isError
        ? { state: 'error' }
        : !here && !locating && noLoc
          ? { state: 'noloc' }
          : { state: 'busy' };
  const rideS = preview?.state === 'ok' ? preview.time : 0; // ride time, s
  const wx = useQuery({
    queryKey: ['wx', dest?.p],
    queryFn: ({ signal }) => forecast(dest!.p, signal),
    enabled: !!dest,
    staleTime: 30 * 60e3,
    select: (d) => summarize(d, Date.now() / 1000 + rideS), // conditions when you get there
  });
  const clock = (t: number) => new Date(t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  useLayoutEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSheetH(innerWidth >= 1024 ? 0 : el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [dest, open]); // the join card unmounts while searching

  // A refresh keeps the planned ride. Location: already allowed? Use it silently; otherwise wait for a tap.
  useEffect(() => {
    const d = readDraft();
    if (d) {
      // After hydration on purpose: the server render has no sessionStorage, so a lazy initial state would mismatch.
      /* eslint-disable react-hooks/set-state-in-effect */
      setDest(d.dest);
      setQ(d.dest.name);
      setCode({ room: d.room, ok: d.ok });
      setMax(d.max);
      /* eslint-enable react-hooks/set-state-in-effect */
      map.current?.jumpTo({ center: d.dest.p, zoom: 14 });
    }
    if (here) return;
    const perm = navigator.permissions?.query({ name: 'geolocation' });
    if (!perm) return setNoLoc(true);
    perm.then(
      (s) => (s.state === 'granted' ? void locate(false) : setNoLoc(true)),
      () => setNoLoc(true),
    );
    // once, on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (dest && code) writeDraft({ dest, room: code.room, ok: code.ok, max });
  }, [dest, code, max]);

  // Fit the map to each new route (not on every sheet resize).
  useEffect(() => {
    const c = route.data?.coords;
    if (!c) return;
    const lon = c.map((x) => x[0]), lat = c.map((x) => x[1]);
    map.current?.fitBounds([[Math.min(...lon), Math.min(...lat)], [Math.max(...lon), Math.max(...lat)]], { padding: pad(), duration: 900, maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.data]);

  const pad = () => ({ top: 80, bottom: sheetH + 24, left: innerWidth >= 1024 ? 432 : 24, right: 24 });

  function locate(fly = true): Promise<LngLat | null> {
    if (here) {
      if (fly) map.current?.flyTo({ center: here, zoom: 15, padding: pad() });
      return Promise.resolve(here);
    }
    setLocating(true);
    return new Promise((done) =>
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const ll: LngLat = [p.coords.longitude, p.coords.latitude];
          setHere(ll);
          setNoLoc(false);
          setLocating(false);
          if (fly) map.current?.flyTo({ center: ll, zoom: 15, padding: pad() });
          done(ll);
        },
        () => {
          setNoLoc(true);
          setLocating(false);
          done(null);
        },
        { enableHighAccuracy: true, timeout: 12e3, maximumAge: 60e3 },
      ),
    );
  }

  function pick(pl: Place) {
    const next = [pl, ...recent.filter((r) => r.id !== pl.id)].slice(0, 5);
    setRecent(next);
    try {
      localStorage.setItem(RECENT, JSON.stringify(next));
    } catch {
      /* storage full or blocked: recents just won't persist */
    }
    setDest(pl);
    setQ(pl.name);
    setOpen(false);
    input.current?.blur();
    map.current?.flyTo({ center: pl.p, zoom: 14, padding: pad(), duration: 900 });
    void reserve(pl);
    if (!here) void locate(false); // the route query starts once there is a location
  }

  // The code is reserved as soon as there is a place, so the leader can read it out before anyone starts.
  async function reserve(pl: Place, by = me?.name.trim() ?? '') {
    if (!me) return;
    let room = code?.room ?? newCode();
    for (let i = 0; i < 6; i++) {
      try {
        await claimTrip({ room, dest: pl.p, name: pl.name, by, lead: me.id, max }, me);
        return setCode({ room, ok: true });
      } catch (e) {
        if ((e as Error).message !== 'taken') return setCode({ room, ok: false });
        room = newCode(); // 0.7% chance at 5000 live rides; try another
      }
    }
    setCode({ room, ok: false });
  }

  function clear() {
    setDest(null);
    setQ('');
    writeDraft(null);
  }

  function start() {
    if (!me || !dest || !me.name.trim() || !code) return;
    const who = { ...me, name: me.name.trim() };
    const trip: Trip = { room: code.room, dest: dest.p, name: dest.name, by: who.name, lead: who.id, max };
    void claimTrip(trip, who).catch(() => {}); // refresh the leader name on the code; the code is already ours
    const keep = new URLSearchParams(location.search);
    const extra = ['sim', 'simv'].filter((k) => keep.get(k)).map((k) => `&${k}=${keep.get(k)}`).join('');
    writeDraft(null); // the active ride takes over resuming
    window.history.replaceState(null, '', tripPath(trip, who.name) + extra);
    setRide(begin(trip, who));
  }

  if (ride) return <RideView ride={ride} />;

  const named = !!me?.name.trim();
  const showRecent = open && !q.trim() && recent.length > 0;
  const showList = (open && q.trim().length >= 3) || showRecent;

  return (
    <MapProvider>
      <main className="fixed inset-0 overflow-hidden bg-surface">
        <BaseMap mapRef={map} center={here ?? BLR} zoom={here ? 14 : 11} attribTop={60} kind={mp.kind} rainUrl={radar.url} traffic={mp.traffic}>
          {here && <MeDot at={here} />}
          {preview?.state === 'ok' && <RouteLine coords={preview.coords} id="preview" />}
          {dest && <DestPin at={dest.p} />}
        </BaseMap>

        {/* search: pill over the map; full screen on phones while typing, a dropdown on desktop */}
        <div
          className={
            open
              ? 'fixed inset-0 z-30 flex flex-col bg-surface lg:absolute lg:inset-auto lg:left-4 lg:top-4 lg:w-[376px] lg:bg-transparent'
              : 'absolute inset-x-3 top-[max(12px,env(safe-area-inset-top))] z-20 lg:left-4 lg:right-auto lg:top-4 lg:w-[376px]'
          }
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const text = q.trim();
              if (found?.[0]) pick(found[0]);
              else if (places.isError && text.length >= 3) askAll();
            }}
            className={`flex items-center bg-surface ${
              open
                ? 'h-[calc(56px+env(safe-area-inset-top))] border-b border-line pt-[env(safe-area-inset-top)] lg:h-12 lg:rounded-t-[24px] lg:border-b-0 lg:pt-0 lg:shadow-pill'
                : 'h-12 rounded-[24px] shadow-pill' // not rounded-full: an infinite radius scales the bottom 24px to 0
            } ${showList ? '' : 'lg:rounded-b-[24px]'}`}
          >
            {open ? (
              <button type="button" onClick={() => setOpen(false)} aria-label="Back" className="grid size-12 shrink-0 place-items-center text-mute">
                <ArrowLeft size={22} />
              </button>
            ) : (
              <span className="grid size-12 shrink-0 place-items-center">
                <Mark size={24} />
              </span>
            )}
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onFocus={() => setOpen(true)}
              placeholder="Where is the crew riding?"
              enterKeyHint="search"
              autoComplete="off"
              aria-label="Search destination"
              className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-mute lg:text-[15px]"
            />
            {q ? (
              <button type="button" onClick={() => { clear(); input.current?.focus(); }} aria-label="Clear" className="grid size-12 shrink-0 place-items-center text-mute">
                <X size={20} />
              </button>
            ) : (
              <MagnifyingGlass size={20} className="mr-3.5 shrink-0 text-mute" />
            )}
            {!open && me && (
              <span className="mr-1.5" title={me.name || 'You'}>
                <Avatar name={me.name || '?'} color={me.color} size={36} />
              </span>
            )}
          </form>

          {showList && (
            <ul
              role="listbox"
              aria-label="Places"
              className="flex-1 overflow-y-auto bg-surface py-2 lg:flex-none lg:rounded-b-[16px] lg:shadow-pill"
            >
              {showRecent && <li className="px-5 pb-1 pt-2 text-[12px] font-medium uppercase tracking-[0.08em] text-mute">Recent</li>}
              {showRecent &&
                recent.map((pl) => (
                  <li key={pl.id}>
                    <button
                      role="option"
                      aria-selected={false}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(pl)}
                      className="flex w-full items-center gap-4 px-4 py-2.5 text-left hover:bg-sunk lg:min-h-[46px] lg:py-1.5"
                    >
                      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-sunk text-mute lg:size-6 lg:bg-transparent">
                        <ClockCounterClockwise size={20} />
                      </span>
                      <span className="min-w-0 lg:flex lg:items-baseline lg:gap-1.5 lg:truncate">
                        <span className="block truncate text-[16px] text-ink lg:inline lg:max-w-full lg:shrink-0 lg:text-[14px] lg:font-medium">{pl.name}</span>
                        <span className="block truncate text-[14px] text-mute lg:inline">{pl.sub}</span>
                      </span>
                    </button>
                  </li>
                ))}
              {!showRecent && !found && (!places.isError || (backupOn && backup.isFetching)) && (
                <li className="flex h-12 items-center gap-3 px-5 text-[14px] text-mute">
                  <CircleNotch size={18} className="animate-spin" /> Searching
                </li>
              )}
              {!showRecent && !found && places.isError && !(backupOn && backup.isFetching) && (
                <li className="px-5 py-3 text-[14px] text-bad">
                  {backupOn && backup.isError ? 'Search is down. Try again in a minute.' : 'Live search is down. Press Enter to search.'}
                </li>
              )}
              {!showRecent && found?.length === 0 && !(places.data?.full === false && !backupOn) && (
                <li className="px-5 py-3 text-[14px] text-mute">No places found. Add the city name.</li>
              )}
              {!showRecent && found?.map((pl) => (
                <li key={pl.id}>
                  <button
                    role="option"
                    aria-selected={false}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(pl)}
                    className="flex w-full items-center gap-4 px-4 py-2.5 text-left hover:bg-sunk lg:min-h-[46px] lg:py-1.5"
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-sunk text-mute lg:size-6 lg:bg-transparent">
                      <MapPin size={20} />
                    </span>
                    <span className="min-w-0 lg:flex lg:items-baseline lg:gap-1.5 lg:truncate">
                      <span className="block truncate text-[16px] text-ink lg:inline lg:max-w-full lg:shrink-0 lg:text-[14px] lg:font-medium">{pl.name}</span>
                      <span className="block truncate text-[14px] text-mute lg:inline">{pl.sub}</span>
                    </span>
                  </button>
                </li>
              ))}
              {!showRecent && places.data?.full === false && !backupOn && q.trim().length >= 3 && (
                <li>
                  <button
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={askAll}
                    className="flex w-full items-center gap-4 px-4 py-2.5 text-left text-[14px] text-blue hover:bg-sunk lg:min-h-[46px] lg:py-1.5"
                  >
                    <span className="grid size-10 shrink-0 place-items-center lg:size-6">
                      <MagnifyingGlass size={20} />
                    </span>
                    Search all places (shops, streets)
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>

        {/* compass, layers, locate */}
        <div className="absolute right-3 z-10 flex flex-col gap-3 transition-[bottom] lg:bottom-6 lg:right-4" style={{ bottom: sheetH + 12 }}>
          <Compass />
          <LayersButton prefs={mp} set={setMp} radarError={radar.error} />
          <button onClick={() => void locate()} aria-label="Show your location" className={`${btn.round} text-blue`}>
            {locating ? <CircleNotch size={22} className="animate-spin" /> : <GpsFix size={22} />}
          </button>
        </div>

        {dest ? (
          <Sheet label={dest.name} sheetRef={sheet}>
            <div className="relative px-4 pb-1 pt-2 lg:px-6">
              <button onClick={clear} aria-label="Close" className="absolute right-3 top-1 grid size-9 place-items-center rounded-full bg-sunk text-mute lg:right-5">
                <X size={18} />
              </button>
              <h1 className="pr-12 text-[22px] leading-7 text-ink">{dest.name}</h1>
              {dest.sub && <p className="mt-0.5 text-[14px] leading-5 text-mute">{dest.sub}</p>}

              <div className="mt-3 flex min-h-6 items-center gap-2 text-[14px] text-mute">
                <Motorcycle size={20} className="shrink-0" />
                {preview?.state === 'ok' && (
                  <span>
                    <b className="text-[16px] font-medium text-go">{fmtDur(preview.time)}</b> ({fmtDist(preview.length)}) by bike
                  </span>
                )}
                {preview?.state === 'busy' && <span>Finding the route…</span>}
                {preview?.state === 'error' && <span>Route unavailable right now. You can still start.</span>}
                {preview?.state === 'noloc' && (
                  <button onClick={() => void locate(false)} className="font-medium text-blue">
                    Turn on location for ride time
                  </button>
                )}
              </div>
              {(wx.data || wx.isError) && (
                <div className="mt-1.5 flex min-h-6 items-start gap-2 text-[14px] leading-6 text-mute">
                  <CloudSun size={20} className="mt-0.5 shrink-0" />
                  {wx.data ? (
                    <span className="min-w-0">
                      {wx.data.temp != null && `${Math.round(wx.data.temp)}° · `}
                      {wx.data.rain != null && `${wx.data.rain}% rain · `}
                      {wx.data.dark && rideS ? <b className="font-medium text-bad">Dark on arrival</b> : null}
                      {wx.data.sunset != null && `${wx.data.dark && rideS ? ' · s' : 'S'}unset ${clock(wx.data.sunset)} · `}
                      <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className="whitespace-nowrap text-[12px] hover:underline">Open-Meteo</a>
                    </span>
                  ) : (
                    <span>Weather unavailable right now.</span>
                  )}
                </div>
              )}
            </div>

            <div className="mx-4 mt-3 rounded-[16px] bg-sunk p-3 pl-4 lg:mx-6">
              <div className="text-[12px] font-medium uppercase leading-4 tracking-[0.08em] text-mute">Ride code</div>
              <div className="mt-1 flex items-center gap-2">
                <div className="flex min-w-0 items-center gap-1">
                  <span className="text-[28px] font-medium leading-9 tracking-[0.16em] text-ink tabular-nums">
                    {code ? <CodeText room={code.room} /> : <CircleNotch size={22} className="my-1.5 animate-spin text-mute" />}
                  </span>
                  {code && <EyeToggle size={20} className="size-10 hover:bg-line/60" />}
                </div>
                {code && (
                  <div className="ml-auto flex shrink-0 items-center gap-2">
                    <button onClick={() => setQr(true)} aria-label="Show QR code" className="grid size-10 place-items-center rounded-full bg-surface text-blue shadow-e1">
                      <QrCode size={20} />
                    </button>
                    <ShareCode room={code.room} trip={{ room: code.room, dest: dest.p, name: dest.name, by: me?.name.trim() ?? '', lead: me?.id }} />
                  </div>
                )}
              </div>
              {code && !code.ok && <div className="mt-1 text-[12px] text-bad">Not saved. Friends can still join by link.</div>}
            </div>

            <div className="mx-4 mt-3 flex items-center gap-3 pl-1 lg:mx-6">
              <span className="flex-1 text-[15px] text-ink">Most riders</span>
              <LimitStepper
                value={max}
                onChange={(v) => {
                  setMax(v);
                  // start() sends the final value again, so a lost update here only matters until then
                  if (me && code?.ok) void claimTrip({ room: code.room, dest: dest.p, name: dest.name, by: me.name.trim(), lead: me.id, max: v }, me).catch(() => {});
                }}
              />
            </div>

            <div className="mt-4 px-4 lg:px-6">
              {me && (!named || editName) ? (
                <Field
                  id="plan-name"
                  label="Your name"
                  value={me.name}
                  onChange={(v) => setMe({ ...me, name: v.slice(0, 24) })}
                  onEnter={() => named && setEditName(false)}
                  placeholder="Vaibhav"
                  autoComplete="nickname"
                />
              ) : (
                me && (
                  <button onClick={() => setEditName(true)} className="flex items-center gap-3 text-[14px] text-mute">
                    <Avatar name={me.name} color={me.color} size={32} />
                    Riding as <span className="font-medium text-ink">{me.name}</span>
                    <PencilSimple size={14} />
                  </button>
                )
              )}
              <button onClick={start} disabled={!named || !code} className={`${btn.primary} mt-4 w-full`}>
                <NavigationArrow size={18} weight="fill" /> Start group ride
              </button>
            </div>
          </Sheet>
        ) : (
          !open && <Sheet label="Join a ride" card sheetRef={sheet}>
            <div className="px-4 pt-1 lg:px-5 lg:pt-4">
              <div className="text-[16px] font-medium text-ink">Got a ride code?</div>
              <CodeInput className="mt-3" />
            </div>
          </Sheet>
        )}
        <Consent ask={!dest} />
        {/* outside the sheet: its slide-in transform would trap a fixed overlay */}
        {qr && code && dest && (
              <QrDialog
                url={location.origin + tripPath({ room: code.room, dest: dest.p, name: dest.name, by: me?.name.trim() ?? '', lead: me?.id }, me?.name.trim() ?? '')}
                room={code.room}
                onClose={() => setQr(false)}
              />
            )}
      </main>
    </MapProvider>
  );
}

function ShareCode({ room, trip }: { room: string; trip: Trip }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  async function share() {
    const url = location.origin + tripPath(trip, trip.by);
    const text = `Ride with me to ${trip.name}. Code ${fmtCode(room)}`;
    if (navigator.share) {
      try {
        return await navigator.share({ title: 'Join my ride', text, url });
      } catch (e) {
        if ((e as Error).name === 'AbortError') return;
      }
    }
    await navigator.clipboard.writeText(`${text} · ${url}`).then(() => setCopied(true), () => {});
  }
  return (
    <button onClick={share} aria-label="Share ride code" className={`${btn.tonal} h-10 shrink-0 px-4`}>
      {copied ? <Check size={18} /> : typeof navigator !== 'undefined' && 'share' in navigator ? <ShareNetwork size={18} /> : <Copy size={18} />}
      {copied ? 'Copied' : 'Share'}
    </button>
  );
}
