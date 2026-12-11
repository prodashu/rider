'use client';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { CircleNotch } from '@phosphor-icons/react';
import { activeRide, findTrip, fmtCode, parseTrip, type Ride } from '@/lib/ride';
import { CodeText } from './code-text';
import { Consent } from './consent';
import { CodeInput } from './code-input';
import { begin, useMe } from './me';
import { BaseMap, DestPin } from './ride-map';
import { RideView } from './ride-view';
import { Avatar, btn, Field, Mark, Sheet } from './ui';

export function Join() {
  const { room } = useParams<{ room: string }>();
  const fromLink = parseTrip(room, useSearchParams());
  // A bare /r/CODE link carries no place: ask the server what the code points to.
  const fetched = useQuery({ queryKey: ['trip', room], queryFn: () => findTrip(room), enabled: !fromLink });

  const [me, setMe] = useMe();
  const [ride, setRide] = useState<Ride | null>(null);
  const trip = fromLink ?? fetched.data ?? null;

  // Reload during a ride: go straight back in, no join screen.
  const resumed = useRef(false);
  useEffect(() => {
    const a = activeRide();
    if (resumed.current || ride || !trip || !me?.name.trim() || a?.room !== trip.room) return;
    resumed.current = true; // StrictMode runs effects twice; one Ride only
    setRide(begin({ ...trip, max: a.max }, { ...me, name: me.name.trim() }));
  }, [trip, me, ride]);

  if (ride) return <RideView ride={ride} />;

  const loading = !fromLink && fetched.isPending;
  const ready = !!trip && !!me?.name.trim();
  const join = () => trip && me && ready && setRide(begin(trip, { ...me, name: me.name.trim() }));

  return (
    <main className="fixed inset-0 overflow-hidden bg-surface">
      {trip ? (
        <BaseMap center={trip.dest} zoom={13}>
          <DestPin at={trip.dest} />
        </BaseMap>
      ) : (
        <div className="absolute inset-0 bg-sunk" />
      )}
      <Link href="/" aria-label="Here Bro home" className="absolute left-3 top-[max(12px,env(safe-area-inset-top))] z-20 grid size-12 place-items-center rounded-full bg-surface shadow-e2 lg:left-4 lg:top-4">
        <Mark size={26} />
      </Link>

      <Sheet label="Join ride">
        <div className="px-4 pb-2 pt-2 lg:px-6">
          {loading ? (
            <div className="flex h-40 items-center justify-center text-mute">
              <CircleNotch className="animate-spin" />
            </div>
          ) : !trip ? (
            <>
              <h1 className="text-[22px] leading-7 text-ink">{fetched.error ? 'Can’t reach the ride' : `No ride with code ${fmtCode(room)}`}</h1>
              <p className="mt-1 text-[14px] text-mute">{fetched.error?.message ?? 'Check the code with your crew.'}</p>
              <CodeInput className="mt-5" />
              <Link href="/plan" className={`${btn.outline} mt-2 w-full`}>
                Start your own ride
              </Link>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-[14px] text-mute">
                {trip.by && <Avatar name={trip.by} color="#5f6368" size={24} />}
                {trip.by ? `${trip.by} invited you` : 'You’re invited'}
              </div>
              <h1 className="mt-2 text-[22px] leading-7 text-ink">{trip.name}</h1>
              <div className="mt-1 text-[14px] text-mute">
                Code <span className="font-medium tracking-[0.12em] text-ink"><CodeText room={trip.room} /></span>
              </div>
              <div className="mt-5">
                {me && (
                  <Field
                    id="join-name"
                    label="Your name"
                    value={me.name}
                    onChange={(v) => setMe({ ...me, name: v.slice(0, 24) })}
                    onEnter={join}
                    placeholder="Aman"
                    autoComplete="nickname"
                  />
                )}
              </div>
              <button onClick={join} disabled={!ready} className={`${btn.primary} mt-4 w-full`}>
                Join ride
              </button>
              <p className="mt-3 text-center text-[12px] text-mute">Location shared with this crew only, only while open.</p>
            </>
          )}
        </div>
      </Sheet>
      <Consent ask={false} />
    </main>
  );
}
