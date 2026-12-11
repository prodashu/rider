'use client';
import { useState, useSyncExternalStore } from 'react';
import { loadMe, parseSim, Ride, saveMe, type Me, type Trip } from '@/lib/ride';

/** Saves the rider and starts the engine. Must run inside the tap (speech + wake lock need a user gesture). */
export function begin(trip: Trip, me: Me) {
  saveMe(me);
  stored = me;
  const ride = new Ride(trip, me, parseSim(new URLSearchParams(location.search)));
  ride.start();
  return ride;
}

const noop = () => () => {};
let stored: Me | null = null;
const readMe = () => (stored ??= loadMe());

/** Rider identity from localStorage (null during server render), plus an editable copy. */
export function useMe() {
  const saved = useSyncExternalStore(noop, readMe, () => null);
  const [edit, setEdit] = useState<Me | null>(null);
  return [edit ?? saved, setEdit] as const;
}
