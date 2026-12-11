'use client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { BatteryLow, Check, CircleNotch, Coffee, Crosshair, Flag, GasPump, Hand, MapPin, NavigationArrow, PaperPlaneRight, Path, Phone, QrCode, ShareNetwork, SpeakerHigh, SpeakerSlash, Warning, X } from '@phosphor-icons/react';
import { MapProvider, type MapRef } from 'react-map-gl/maplibre';
import { dist, fmtDist, fmtDur, type LngLat } from '@/lib/geo';
import { fmtCode, gapOf, SIGNALS, tripPath, type Mate, type Ride, type Summary, type View } from '@/lib/ride';
import type { SignalKind } from '@/lib/rooms';
import { RideMap } from './ride-map';
import { Compass, LayersButton, useMapPrefs, useRadar } from './map-layers';
import { StopPins, StopsButton, type Found } from './stops-panel';
import { TurnIcon } from './turn-icon';
import { CodeText, EyeToggle } from './code-text';
import { QrDialog } from './qr';
import { Avatar, btn, LimitStepper } from './ui';

const LG = 1024;
const FAR = 1500; // metres of along-road gap worth showing while riding

export function RideView({ ride }: { ride: Ride }) {
  const view = useSyncExternalStore(ride.subscribe, ride.get, ride.get);
  const router = useRouter();
  const top = useRef<HTMLDivElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const [night] = useState(() => {
    const h = new Date().getHours();
    return h < 6 || h >= 19;
  });
  const [follow, setFollow] = useState(true);
  const [overview, setOverview] = useState(0);
  const [crewOpen, setCrewOpen] = useState(false);
  const [box, setBox] = useState({ w: 390, topH: 110, botH: 96 });
  const mapRef = useRef<MapRef>(null);
  const [picking, setPicking] = useState(false);
  const [qr, setQr] = useState(false);
  const [done, setDone] = useState<Summary | null>(null);
  const [mp, setMp] = useMapPrefs();
  const [found, setFound] = useState<Found | null>(null);
  const radar = useRadar(mp.rain);

  useLayoutEffect(() => {
    const measure = () => setBox({ w: innerWidth, topH: top.current?.offsetHeight ?? 110, botH: bottom.current?.offsetHeight ?? 96 });
    measure();
    const ro = new ResizeObserver(measure);
    if (top.current) ro.observe(top.current);
    if (bottom.current) ro.observe(bottom.current);
    addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      removeEventListener('resize', measure);
    };
  }, []);

  // Road safety: the crew sheet closes itself after 12 s once the bike is moving.
  const moving = (view.me?.speed ?? 0) > 3;
  useEffect(() => {
    if (!crewOpen || !moving) return;
    const t = setTimeout(() => setCrewOpen(false), 12e3);
    return () => clearTimeout(t);
  }, [crewOpen, moving]);

  const wide = box.w >= LG;
  // Keep the rider clear of the banner and the bottom bar, low on screen for look-ahead.
  const pad = useMemo(
    () => ({ top: box.topH + 70, bottom: (wide ? 0 : box.botH) + 40, left: wide ? 440 : 24, right: 24 }),
    [wide, box.topH, box.botH],
  );

  useEffect(() => { router.prefetch('/plan'); }, [router]); // End opens it at once, even on a slow network
  const end = () => {
    const s = ride.summary();
    ride.end();
    if (s.dist < 100) router.push('/plan'); // nothing worth a summary
    else setDone(s);
  };

  const pick = () => {
    setCrewOpen(false);
    setFollow(false);
    setPicking(true);
  };

  const far = view.crew
    .map((m) => ({ m, g: gapOf(m, view.prog) }))
    .filter((x) => !x.m.flags.arrived && x.g != null && x.g > FAR)
    .sort((a, b) => (b.g as number) - (a.g as number))[0];

  return (
    <MapProvider>
      <div className={`fixed inset-0 overflow-hidden ${night ? 'night bg-[#1f2430]' : 'bg-surface'}`}>
        <RideMap
          view={view}
          trip={ride.trip}
          night={night}
          kind={mp.kind}
          rainUrl={radar.url}
          traffic={mp.traffic}
          northUp={mp.northUp}
          follow={follow}
          onUserMove={() => setFollow(false)}
          overview={overview}
          pad={pad}
          attribTop={wide ? 0 : box.topH}
          mapRef={mapRef}
        >
          <StopPins found={found} />
        </RideMap>

        {/* top: next turn, then any incoming signal; above the open crew sheet so a message is never hidden */}
        <div
          ref={top}
          className="pointer-events-none absolute inset-x-0 z-[15] top-0 flex flex-col gap-2 p-2 pt-[max(8px,env(safe-area-inset-top))] lg:w-[416px] lg:p-4"
        >
          <div className="pointer-events-auto">
            <NavBanner view={view} dest={ride.trip.name} />
          </div>
          <AnimatePresence>{view.signal && <SignalCard key={view.signal.sid} ride={ride} s={view.signal} />}</AnimatePresence>
        </div>

        {/* map buttons, right */}
        <div className="absolute right-3 flex flex-col gap-3 transition-[bottom] lg:right-4" style={{ bottom: (wide ? 0 : box.botH) + 16 }}>
          <Compass northUp={mp.northUp} onToggle={() => { setMp({ northUp: !mp.northUp }); setFollow(true); }} />
          <LayersButton prefs={mp} set={setMp} radarError={radar.error} />
          <StopsButton
            route={view.route}
            along={view.route && view.prog ? view.route.length - view.prog.remaining : 0}
            found={found}
            onFound={setFound}
            onFly={(p) => { setFollow(false); mapRef.current?.flyTo({ center: p, zoom: 15, duration: 800 }); }}
            onMeet={(s) => ride.setMeet(s.p, s.name)}
          />
          <button aria-label={view.muted ? 'Unmute voice' : 'Mute voice'} onClick={() => ride.toggleMute()} className={`${btn.round} ${view.muted ? 'text-bad' : ''}`}>
            {view.muted ? <SpeakerSlash size={22} /> : <SpeakerHigh size={22} />}
          </button>
          <button aria-label="Route overview" onClick={() => { setFollow(false); setOverview((n) => n + 1); }} className={btn.round}>
            <Path size={22} />
          </button>
        </div>

        {/* left, above the bar: re-centre, or the one crew fact worth a glance */}
        <div className="absolute left-3 flex flex-col items-start gap-2 transition-[bottom] lg:left-4" style={{ bottom: (wide ? box.botH + 16 : box.botH) + 16 }}>
          {view.me && <Speed ms={view.me.speed} />}
          <AnimatePresence>
            {!follow && (
              <motion.button
                key="recentre"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 8 }}
                onClick={() => setFollow(true)}
                className="flex h-12 items-center gap-2 rounded-full bg-surface px-5 text-[15px] font-medium text-blue shadow-e2"
              >
                <NavigationArrow size={18} weight="fill" /> Re-centre
              </motion.button>
            )}
          </AnimatePresence>
          {view.meet && view.me && !picking && (
            <button onClick={() => setCrewOpen(true)} className="flex h-10 max-w-[70vw] items-center gap-2 rounded-full bg-surface pl-2 pr-4 text-[14px] text-ink shadow-e2">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#fbbc04] text-[#202124]"><Flag size={14} /></span>
              <span className="truncate">{view.meet.label}</span>
              <b className="shrink-0 font-medium">{fmtDist(dist(view.me.p, [view.meet.lon, view.meet.lat]))}</b>
            </button>
          )}
          {!view.crew.length ? (
            <button onClick={() => invite(ride)} className="flex h-10 items-center gap-2 rounded-full bg-surface pl-3 pr-4 text-[14px] text-ink shadow-e2">
              <ShareNetwork size={16} className="text-blue" /> Code <b className="font-medium tracking-[0.12em]"><CodeText room={ride.trip.room} /></b>
            </button>
          ) : (
            far && (
              <button onClick={() => setCrewOpen(true)} className="flex h-10 items-center gap-2 rounded-full bg-surface pl-1.5 pr-4 text-[14px] text-ink shadow-e2">
                <Avatar name={far.m.name} color={far.m.color} size={28} />
                {far.m.name} · <b className="font-medium text-[#b06000]">{fmtDist(far.g as number)} behind</b>
              </button>
            )
          )}
        </div>

        {/* bottom bar */}
        <div
          ref={bottom}
          style={{ maxHeight: `calc(100dvh - ${box.topH + (wide ? 16 : 0) + 8}px)` }} // never under the turn banner
          className="absolute inset-x-0 bottom-0 z-10 flex flex-col rounded-t-[24px] bg-surface px-3 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 shadow-e2 lg:bottom-4 lg:left-4 lg:right-auto lg:w-[400px] lg:rounded-[24px] lg:pb-3"
        >
          <div className="flex shrink-0 items-center gap-2">
            <EndButton onEnd={end} />
            <button onClick={() => setCrewOpen((o) => !o)} aria-expanded={crewOpen} className="min-w-0 flex-1 text-center">
              <Eta view={view} dest={ride.trip.dest} />
            </button>
            <button onClick={() => setCrewOpen((o) => !o)} aria-label={`Crew, ${view.crew.length + 1} riders`} aria-expanded={crewOpen} className="flex h-12 shrink-0 items-center pr-1">
              <span className="flex -space-x-2.5">
                {[{ id: 'me', name: ride.me.name, color: ride.me.color }, ...view.crew].slice(0, 3).map((r) => (
                  <span key={r.id} className="rounded-full ring-2 ring-surface">
                    <Avatar name={r.name} color={r.color} size={32} />
                  </span>
                ))}
              </span>
              {view.crew.length > 2 && <span className="ml-1 text-[13px] font-medium text-mute">+{view.crew.length - 2}</span>}
            </button>
          </div>
          <AnimatePresence initial={false}>
            {crewOpen && (
              <motion.div
                key="crew"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.25, ease: [0.2, 0, 0, 1] }}
                className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:none]"
              >
                <CrewPanel ride={ride} view={view} onPick={pick} onQr={() => setQr(true)} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {picking && <MeetPicker ride={ride} mapRef={mapRef} onClose={() => { setPicking(false); setFollow(true); }} />}
        {qr && (
          <QrDialog url={location.origin + tripPath(ride.trip, ride.trip.by || ride.me.name)} room={ride.trip.room} onClose={() => setQr(false)} />
        )}
        {view.ended && !done && (
          <div role="status" className="fixed inset-0 z-50 grid place-items-center bg-surface text-[16px] text-mute">
            <span className="flex items-center gap-2"><CircleNotch size={20} className="animate-spin" /> Ride ended</span>
          </div>
        )}
        {done && <RideSummary s={done} dest={ride.trip.name} onDone={() => router.push('/plan')} />}
        <Snackbar toast={view.toast} bottom={(wide ? 16 : box.botH) + 76} />
        {view.gpsError && <Blocker text={view.gpsError} />}
      </div>
    </MapProvider>
  );
}

/** Own speed, where Google's navigation puts it. */
function Speed({ ms }: { ms: number | null }) {
  const kmh = ms == null ? null : Math.round(ms * 3.6);
  return (
    <div className="grid size-14 place-items-center content-center rounded-full bg-surface text-ink shadow-e2" aria-label={kmh == null ? 'Speed unknown' : `${kmh} km/h`} role="status">
      <span className="text-[20px] font-medium leading-none tabular-nums">{kmh ?? '–'}</span>
      <span className="text-[10px] leading-3 text-mute">km/h</span>
    </div>
  );
}

// ---------------------------------------------------------------- banner
function NavBanner({ view, dest }: { view: View; dest: string }) {
  const { route, prog, me, routeError } = view;
  const arrived = !!route && !!prog && (prog.next < 0 || prog.remaining < 40);
  let icon: React.ReactNode, title: string, small: string | null = null, then: React.ReactNode = null;
  let tone = 'bg-nav';

  if (!me) {
    [icon, title, small, tone] = [<MapPin key="i" size={36} className="animate-pulse" />, 'Finding you', 'Waiting for GPS', 'bg-[#3c4043]'];
  } else if (!route || !prog) {
    icon = routeError ? <Warning size={36} /> : <CircleNotch size={36} className="animate-spin" />;
    [title, small, tone] = [routeError ? 'No route yet' : 'Routing', routeError ?? dest, 'bg-[#3c4043]'];
  } else if (arrived) {
    [icon, title, small] = [<TurnIcon key="i" m={{ type: 4, instruction: '', begin_shape_index: 0 }} size={44} />, 'You’ve arrived', dest];
  } else {
    const m = route.maneuvers[prog.next];
    icon = <TurnIcon m={m} size={44} />;
    small = fmtDist(prog.toNext);
    title = m.street_names?.slice(0, 2).join(' / ') || m.instruction.replace(/\.$/, '');
    const after = route.maneuvers[prog.next + 1];
    if (after && route.cum[after.begin_shape_index] - route.cum[m.begin_shape_index] < 400) {
      then = (
        <div className="flex items-center gap-2 bg-nav-2 px-4 py-1.5 text-[15px] font-medium">
          Then <TurnIcon m={after} size={22} />
        </div>
      );
    }
  }

  return (
    <div className={`overflow-hidden rounded-[16px] text-white shadow-e2 ${tone}`} role="status" aria-live="polite">
      <div className="flex min-h-[88px] items-center gap-3 py-3 pl-2 pr-4">
        <div className="flex w-[68px] shrink-0 flex-col items-center">
          {icon}
          {small && me && route && !arrived && <div className="mt-0.5 text-[17px] font-medium tabular-nums">{small}</div>}
        </div>
        <div className="min-w-0">
          <div className="line-clamp-2 text-[24px] font-medium leading-[30px]">{title}</div>
          {small && (!route || arrived || !me) && <div className="line-clamp-2 text-[15px] text-white/80">{small}</div>}
        </div>
      </div>
      {then}
    </div>
  );
}

function Eta({ view, dest }: { view: View; dest: LngLat }) {
  const p = view.prog;
  if (!p)
    return (
      <div className="text-[15px] text-mute">
        {!view.live ? 'Connecting…' : view.me ? `${fmtDist(dist(view.me.p, dest))} away, straight line` : 'Waiting for GPS'}
      </div>
    );
  const arrive = new Date(view.now + p.eta * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <>
      <div className="text-[24px] font-medium leading-8 text-go tabular-nums">{fmtDur(p.eta)}</div>
      <div className="flex items-center justify-center gap-1.5 text-[15px] text-mute tabular-nums">
        {!view.live && <span className="size-2 rounded-full bg-[#f29900]" title="Reconnecting" />}
        {fmtDist(p.remaining)} · {arrive}
      </div>
    </>
  );
}

function EndButton({ onEnd }: { onEnd: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed ? (
    <button onClick={onEnd} className="h-12 shrink-0 rounded-full bg-bad px-4 text-[15px] font-medium text-white">
      End ride
    </button>
  ) : (
    <button onClick={() => setArmed(true)} aria-label="End ride" className="grid size-12 shrink-0 place-items-center rounded-full bg-sunk text-ink">
      <X size={22} />
    </button>
  );
}

// ---------------------------------------------------------------- crew sheet
const SIGNAL_ICONS: Record<Exclude<SignalKind, 'ok' | 'msg'>, typeof Hand> = { wait: Hand, fuel: GasPump, break: Coffee, help: Warning };

function CrewPanel({ ride, view, onPick, onQr }: { ride: Ride; view: View; onPick: () => void; onQr: () => void }) {
  const lead = ride.trip.lead;
  const rows = [
    { id: ride.me.id, name: ride.me.name, color: ride.me.color, rem: view.prog?.remaining ?? null, me: true } as const,
    ...view.crew,
  ].sort((a, b) => (a.rem ?? Infinity) - (b.rem ?? Infinity));

  return (
    <div className="pt-3">
      <div className="mx-1 border-t border-line" />
      <div className="flex items-center gap-2 px-2 pt-3">
        <span className={`size-2 rounded-full ${view.live ? 'bg-go' : 'bg-[#f29900]'}`} title={view.live ? 'Live' : 'Reconnecting'} />
        <button onClick={() => ride.speakStatus()} className="flex-1 text-left text-[16px] font-medium text-ink">
          Crew · {rows.length}
          {view.max != null && <span className="text-mute"> of {view.max}</span>}
        </button>
        <button onClick={() => invite(ride)} className="flex h-9 items-center gap-1.5 rounded-full border border-line px-3 text-[14px] font-medium text-blue">
          <ShareNetwork size={15} /> <span className="tracking-[0.12em]"><CodeText room={ride.trip.room} /></span>
        </button>
        <EyeToggle className="size-9" />
        <button onClick={onQr} aria-label="Show QR code" className="grid size-9 place-items-center rounded-full border border-line text-blue">
          <QrCode size={17} />
        </button>
      </div>

      <ol className="mt-1 max-h-[34dvh] overflow-y-auto overscroll-contain px-2 [scrollbar-width:none]">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-3 py-2">
            <Avatar name={r.name} color={r.color} size={40} ring={'me' in r} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] text-ink">
                {r.name}
                {'me' in r && <span className="text-mute"> (you)</span>}
                {r.id === lead && <span className="ml-1.5 rounded-full bg-blue-soft px-2 py-0.5 align-middle text-[11px] font-medium text-blue">Lead</span>}
              </div>
              <div className="truncate text-[14px] text-mute">
                {'me' in r ? 'Sharing live' : status(r, view.now)}
                {'bat' in r && r.bat != null && r.bat <= 20 && (
                  <span className="text-bad"> · <BatteryLow size={14} className="inline align-[-2px]" /> {r.bat}%</span>
                )}
              </div>
            </div>
            {'me' in r ? null : <Gap m={r} view={view} />}
          </li>
        ))}
      </ol>
      {view.crew.length === 0 && (
        <p className="px-2 pb-1 text-[14px] text-mute">
          Friends open Here Bro and type <b className="font-medium tracking-[0.12em] text-ink"><CodeText room={ride.trip.room} /></b>
        </p>
      )}

      {ride.trip.lead === ride.me.id && (
        <div className="mx-2 mt-2 flex items-center gap-3 px-1">
          <span className="flex-1 text-[15px] text-ink">Most riders</span>
          <LimitStepper value={view.max} onChange={(v) => ride.setMax(v)} />
        </div>
      )}
      <MeetRow ride={ride} view={view} onPick={onPick} />
      <SignalRow ride={ride} />
      <MessageRow ride={ride} moving={(view.me?.speed ?? 0) > 3} />
    </div>
  );
}

// ---------------------------------------------------------------- meet point
function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => {
    if (busy) return; // double tap
    setBusy(true);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };
  return [busy, run] as const;
}

function MeetRow({ ride, view, onPick }: { ride: Ride; view: View; onPick: () => void }) {
  const [busy, run] = useBusy();
  const m = view.meet;
  return (
    <div className="mx-2 mt-2 flex items-center gap-3 rounded-[16px] bg-sunk p-2 pl-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-[#fbbc04] text-[#202124]">
        <Flag size={17} />
      </span>
      {m ? (
        <>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] text-ink">{m.label}</div>
            <div className="truncate text-[13px] text-mute">
              Meet point · {m.by}
              {view.me && ` · ${fmtDist(dist(view.me.p, [m.lon, m.lat]))}`}
            </div>
          </div>
          <button disabled={busy} onClick={() => run(() => ride.clearMeet())} className="h-9 shrink-0 rounded-full px-3 text-[14px] font-medium text-blue disabled:text-mute">
            {busy ? <CircleNotch size={16} className="animate-spin" /> : 'Clear'}
          </button>
        </>
      ) : (
        <>
          <div className="min-w-0 flex-1 text-[15px] text-ink">Meet point</div>
          <button
            disabled={busy || !view.me}
            onClick={() => run(() => ride.setMeet(view.me!.p))}
            className="h-9 shrink-0 rounded-full px-2.5 text-[14px] font-medium text-blue disabled:text-mute"
          >
            {busy ? <CircleNotch size={16} className="animate-spin" /> : 'Here'}
          </button>
          <button onClick={onPick} className="flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-surface px-3 text-[14px] font-medium text-blue shadow-e1">
            <Crosshair size={15} /> Pick
          </button>
        </>
      )}
    </div>
  );
}

function MeetPicker({ ride, mapRef, onClose }: { ride: Ride; mapRef: RefObject<MapRef | null>; onClose: () => void }) {
  const [busy, run] = useBusy();
  const set = () =>
    run(async () => {
      const map = mapRef.current;
      if (!map) return;
      const c = map.getContainer();
      const { lng, lat } = map.unproject([c.clientWidth / 2, c.clientHeight / 2]);
      if (await ride.setMeet([lng, lat])) onClose();
    });
  return (
    <>
      {/* pin tip sits on the map centre */}
      <svg aria-hidden width="36" height="48" viewBox="0 0 36 48" className="pointer-events-none absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-full drop-shadow-md">
        <path d="M18 47C18 47 34 28 34 17A16 16 0 0 0 2 17c0 11 16 30 16 30Z" fill="#fbbc04" stroke="#fff" strokeWidth="2" />
        <circle cx="18" cy="17" r="6" fill="#202124" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 z-20 rounded-t-[24px] bg-surface p-4 pb-[max(16px,env(safe-area-inset-bottom))] shadow-e2 lg:bottom-4 lg:left-4 lg:w-[400px] lg:rounded-[24px]">
        <p className="text-[16px] text-ink">Move the map to the meet spot</p>
        <p className="mt-0.5 text-[14px] text-mute">Everyone&apos;s route will pass through it.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className={btn.outline}>Cancel</button>
          <button disabled={busy} onClick={set} className={btn.primary}>
            {busy && <CircleNotch size={18} className="animate-spin" />} Set meet point
          </button>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- summary
function RideSummary({ s, dest, onDone }: { s: Summary; dest: string; onDone: () => void }) {
  const avg = s.moving > 0 ? (s.dist / s.moving) * 3.6 : 0;
  const tiles = [
    ['Distance', fmtDist(s.dist)],
    ['Moving time', fmtDur(s.moving)],
    ['Avg speed', `${Math.round(avg)} km/h`],
    ['Top speed', `${Math.round(s.top * 3.6)} km/h`],
  ];
  const share = async () => {
    const text = `Rode ${fmtDist(s.dist)} to ${dest}: ${fmtDur(s.moving)} moving, top ${Math.round(s.top * 3.6)} km/h.`;
    try {
      if (navigator.share) await navigator.share({ text, url: location.origin });
      else await navigator.clipboard.writeText(`${text} ${location.origin}`);
    } catch {
      /* share sheet closed */
    }
  };
  return (
    <div className="absolute inset-0 z-30 grid place-items-center bg-black/40 p-4" role="dialog" aria-modal aria-label="Ride summary">
      <div className="sheet-in w-full max-w-[360px] rounded-[28px] bg-surface p-6 shadow-e2">
        <p className="text-[14px] text-mute">Ride ended</p>
        <h2 className="mt-1 truncate text-[22px] text-ink">{dest}</h2>
        <dl className="mt-5 grid grid-cols-2 gap-3">
          {tiles.map(([k, v]) => (
            <div key={k} className="rounded-[16px] bg-sunk p-3">
              <dt className="text-[13px] text-mute">{k}</dt>
              <dd className="mt-1 text-[20px] font-medium tabular-nums text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-6 flex justify-end gap-2">
          <button onClick={share} className={btn.outline}><ShareNetwork size={17} /> Share</button>
          <button autoFocus onClick={onDone} className={btn.primary}>Done</button>
        </div>
      </div>
    </div>
  );
}

function status(m: Mate, now: number) {
  const ago = Math.max(0, Math.round((now - m.seenAt) / 1000));
  if (m.flags.arrived) return 'Arrived';
  if (m.flags.lost) return `No signal · ${ago < 120 ? `${ago}s` : `${Math.round(ago / 60)} min`}`;
  if (m.speed != null && m.speed < 1) return 'Stopped';
  return m.speed != null ? `${Math.round(m.speed * 3.6)} km/h` : 'Live';
}

function Gap({ m, view }: { m: Mate; view: View }) {
  const g = gapOf(m, view.prog);
  let big: string, small = '', tone = 'text-ink';
  if (m.flags.arrived) [big, tone] = ['Arrived', 'text-go'];
  else if (g == null) [big, small] = [view.me ? fmtDist(dist([m.lon, m.lat], view.me.p)) : '—', 'away'];
  else if (Math.abs(g) < 150) [big, tone] = ['With you', 'text-go'];
  else {
    big = fmtDist(Math.abs(g));
    const dt = m.eta != null && view.prog ? Math.abs(m.eta - view.prog.eta) : null;
    small = `${g > 0 ? 'behind' : 'ahead'}${dt != null && dt >= 60 ? ` · ${fmtDur(dt)}` : ''}`;
    if (g > FAR) tone = 'text-[#b06000]';
  }
  return (
    <div className="shrink-0 text-right">
      <div className={`text-[16px] font-medium tabular-nums ${tone}`}>{big}</div>
      {small && <div className="text-[12px] text-mute">{small}</div>}
    </div>
  );
}

function SignalRow({ ride }: { ride: Ride }) {
  const [sent, setSent] = useState<SignalKind | null>(null);
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(null), 1800);
    return () => clearTimeout(t);
  }, [sent]);
  return (
    <div className="mt-2 grid grid-cols-4 border-t border-line pt-3">
      {(Object.keys(SIGNAL_ICONS) as (keyof typeof SIGNAL_ICONS)[]).map((k) => {
        const Icon = sent === k ? Check : SIGNAL_ICONS[k];
        const help = k === 'help';
        return (
          <button key={k} onClick={async () => (await ride.send(k)) && setSent(k)} className="flex flex-col items-center gap-1.5 py-1 active:scale-95">
            <span
              className={`grid size-14 place-items-center rounded-full transition-colors ${
                sent === k ? 'bg-blue text-white' : help ? 'bg-bad-soft text-bad' : 'bg-blue-soft text-blue'
              }`}
            >
              <Icon size={24} />
            </span>
            <span className={`text-[12px] font-medium ${help ? 'text-bad' : 'text-blue'}`}>{sent === k ? 'Sent' : SIGNALS[k].label}</span>
          </button>
        );
      })}
    </div>
  );
}

const QUICK = ['Slow down', 'Pull over ahead', 'Chai stop ☕', 'All good 👍'];

/** A short note to the crew. Quick replies always work; typing only when stopped (over ~11 km/h it locks). */
function MessageRow({ ride, moving }: { ride: Ride; moving: boolean }) {
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, run] = useBusy();
  useEffect(() => {
    if (!sent) return;
    const t = setTimeout(() => setSent(false), 1800);
    return () => clearTimeout(t);
  }, [sent]);
  const send = (t: string, typed: boolean) =>
    run(async () => {
      if (!(await ride.send('msg', t))) return;
      setSent(true);
      if (typed) setText('');
    });
  return (
    <div className="mx-2 mt-3 border-t border-line px-1 pt-3">
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1 [scrollbar-width:none]">
        {QUICK.map((q) => (
          <button key={q} type="button" disabled={busy} onClick={() => send(q, false)} className="h-9 shrink-0 rounded-full border border-line px-3.5 text-[14px] text-ink transition hover:bg-sunk active:scale-95">
            {q}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim() && !moving) send(text, true);
        }}
        className="mt-2 flex items-center gap-2"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={80}
          disabled={moving}
          placeholder={moving ? 'Stop to type a message' : 'Message the crew'}
          enterKeyHint="send"
          aria-label="Message the crew"
          className="h-11 min-w-0 flex-1 rounded-full bg-sunk px-4 text-[15px] text-ink outline-none transition placeholder:text-mute focus:ring-2 focus:ring-blue disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={moving || busy || !text.trim()}
          aria-label="Send message"
          className="grid size-11 shrink-0 place-items-center rounded-full bg-blue text-surface transition active:scale-95 disabled:bg-sunk disabled:text-mute"
        >
          {sent ? <Check size={20} weight="bold" /> : busy ? <CircleNotch size={20} className="animate-spin" /> : <PaperPlaneRight size={20} weight="fill" />}
        </button>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- overlays
function SignalCard({ ride, s }: { ride: Ride; s: NonNullable<View['signal']> }) {
  const help = s.kind === 'help';
  const msg = s.kind === 'msg';
  useEffect(() => {
    if (help) return; // help stays until someone acknowledges it
    const t = setTimeout(() => ride.dismissSignal(), msg ? 5000 : 12000);
    return () => clearTimeout(t);
  }, [ride, help, msg]);
  return (
    <motion.div
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
      className={`pointer-events-auto flex flex-col gap-2 rounded-[16px] p-3 shadow-e2 ${help ? 'bg-bad text-white' : 'bg-surface text-ink'}`}
      role="alert"
    >
      <div className="flex items-center gap-3">
        <Avatar name={s.name} color={s.color} size={44} />
        <div className="min-w-0 flex-1">
          <div className={`text-[13px] ${help ? 'text-white/85' : 'text-mute'}`}>{s.name}</div>
          {msg ? (
            <div className="line-clamp-3 break-words text-[17px] font-medium leading-[22px]">{s.text}</div>
          ) : (
            <div className="truncate text-[20px] font-medium leading-6">{SIGNALS[s.kind].card}</div>
          )}
        </div>
        {s.kind !== 'ok' && (
          <button
            onClick={() => { void ride.send('ok'); ride.dismissSignal(); }}
            className={`h-10 rounded-full px-5 text-[15px] font-medium ${help ? 'bg-white text-bad' : 'bg-blue text-white'}`}
          >
            OK
          </button>
        )}
        <button onClick={() => ride.dismissSignal()} aria-label="Dismiss" className="grid size-9 place-items-center rounded-full opacity-70 hover:opacity-100">
          <X size={18} />
        </button>
      </div>
      {help && (
        // 112: India's single emergency number (police, fire, ambulance)
        <a href="tel:112" className="flex h-11 items-center justify-center gap-2 rounded-full bg-white/20 text-[15px] font-medium">
          <Phone size={18} weight="fill" /> Call 112, emergency
        </a>
      )}
    </motion.div>
  );
}

function Snackbar({ toast, bottom }: { toast: View['toast']; bottom: number }) {
  const [gone, setGone] = useState(0);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setGone(toast.id), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  const shown = toast && toast.id !== gone ? toast : null;
  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          key={shown.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="absolute inset-x-3 z-10 mx-auto max-w-[400px] rounded-[8px] bg-[#323232] px-4 py-3.5 text-[14px] text-white shadow-e2 lg:left-4 lg:mx-0"
          style={{ bottom }}
          role="status"
        >
          {shown.text}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function Blocker({ text }: { text: string }) {
  return (
    <div className="absolute inset-0 z-20 grid place-items-center bg-surface p-8">
      <div className="max-w-sm text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-full bg-bad-soft text-bad">
          <MapPin size={30} />
        </div>
        <h2 className="mt-5 text-[22px] text-ink">Location needed</h2>
        <p className="mt-2 text-[14px] text-mute">{text}</p>
        <button onClick={() => location.reload()} className={`${btn.primary} mt-6`}>
          Try again
        </button>
      </div>
    </div>
  );
}

async function invite(ride: Ride) {
  const url = location.origin + tripPath(ride.trip, ride.trip.by || ride.me.name);
  const text = `Ride with me to ${ride.trip.name}. Code ${fmtCode(ride.trip.room)}`;
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Join my ride on Here Bro', text, url });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(`${text} · ${url}`);
    ride.toast('Code and link copied');
  } catch {
    ride.toast(url);
  }
}
