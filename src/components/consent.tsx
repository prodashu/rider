'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { Cookie } from '@phosphor-icons/react';
import Script from 'next/script';

// Asks once before any counting. Cookies: hb_v (date of the last visit, for the first-party count) and,
// only when NEXT_PUBLIC_GA_ID is set, Google Analytics' _ga cookies. Nothing loads or is set before "Allow".
const GA = process.env.NEXT_PUBLIC_GA_ID; // GA4 measurement id, G-XXXXXXX
const KEY = 'saath:consent';
const COOKIE = 'hb_v';
const subs = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY); // 'yes' | 'no' | null
  } catch {
    return 'no'; // storage blocked: never ask, never count
  }
};
function choose(v: 'yes' | 'no' | null) {
  try {
    if (v) localStorage.setItem(KEY, v);
    else localStorage.removeItem(KEY);
  } catch {}
  if (v !== 'yes') {
    const names = document.cookie.split('; ').map((c) => c.split('=')[0]).filter((n) => n === COOKIE || n.startsWith('_ga'));
    // GA sets its cookies on the parent domain, so clear both forms
    for (const n of names) for (const d of ['', `; domain=.${location.hostname}`]) document.cookie = `${n}=; max-age=0; path=/${d}`;
  }
  subs.forEach((f) => f());
}
/** Footer link: forget the answer so the question shows again. */
export const resetConsent = () => choose(null);

let counted = '';
function hit() {
  if (counted === location.pathname) return; // StrictMode runs effects twice in dev
  counted = location.pathname;
  const today = new Date().toLocaleDateString('en-CA');
  const last = document.cookie.match(/(?:^|; )hb_v=([^;]*)/)?.[1];
  document.cookie = `${COOKIE}=${today}; max-age=${400 * 86400}; path=/; samesite=lax`;
  const url = `/api/hit?d=${last !== today ? 1 : 0}&n=${last ? 0 : 1}`;
  if (!navigator.sendBeacon?.(url)) void fetch(url, { method: 'POST', keepalive: true }).catch(() => {});
  ga();
}

type Gtag = (...args: unknown[]) => void;
/** GA page view without personal data: ride links carry rider names and coordinates in the query, codes in the path. */
function ga() {
  if (!GA) return;
  const w = window as Window & { dataLayer?: unknown[]; gtag?: Gtag };
  if (w.gtag) return w.gtag('event', 'page_view', { page_location: location.origin + location.pathname, page_title: document.title });
  // The Google tag sends its own page_view with the real URL on load, even with send_page_view: false, so URLs can't be
  // rewritten: drop every hit while on a ride page. GA reads this opt-out flag per hit, so client-side moves are covered.
  Object.defineProperty(w, `ga-disable-${GA}`, { get: () => location.pathname.startsWith('/r/') });
  w.dataLayer = w.dataLayer || [];
  // eslint-disable-next-line prefer-rest-params -- gtag.js reads the arguments object, not an array
  w.gtag = function () { w.dataLayer!.push(arguments); } as Gtag;
  w.gtag('js', new Date());
  w.gtag('config', GA); // first page_view comes from the tag itself
}

/** Counts this page if allowed. `ask` shows the question when there is no answer yet (never on the ride screen). */
export function Consent({ ask = true }: { ask?: boolean }) {
  const choice = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), read, () => 'no');
  useEffect(() => {
    if (choice === 'yes') hit();
  }, [choice]);
  if (choice === 'yes') return GA ? <Script id="ga" src={`https://www.googletagmanager.com/gtag/js?id=${GA}`} /> : null;
  if (!ask || choice !== null) return null;
  return (
    <div
      role="dialog"
      aria-label="Cookies"
      className="sheet-in fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-[420px] items-center gap-3 rounded-[20px] bg-[#202124] p-3 pl-4 text-white shadow-e2 sm:left-4 sm:right-auto sm:mx-0"
    >
      <Cookie size={22} className="shrink-0 text-[#fbbc04]" />
      <p className="min-w-0 flex-1 text-[13px] leading-[18px] text-white/85">
        {GA ? 'Cookies to count visits, via Google Analytics. No ads, nothing sold.' : 'One cookie to count visitors. No ads, nothing sold.'}
      </p>
      <button onClick={() => choose('no')} className="h-9 shrink-0 rounded-full px-3 text-[14px] font-medium text-white/75 hover:text-white">
        No
      </button>
      <button onClick={() => choose('yes')} className="h-9 shrink-0 rounded-full bg-[#8ab4f8] px-4 text-[14px] font-medium text-[#202124]">
        Allow
      </button>
    </div>
  );
}
