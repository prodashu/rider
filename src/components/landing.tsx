'use client';
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  BatteryLowIcon,
  BrowserIcon,
  CompassIcon,
  EyeSlashIcon,
  FlagIcon,
  GasPumpIcon,
  GaugeIcon,
  GlobeHemisphereEastIcon,
  HandIcon,
  MapTrifoldIcon,
  MoonIcon,
  PersonSimpleBikeIcon,
  PhoneIcon,
  QrCodeIcon,
  SpeakerHighIcon,
  UsersThreeIcon,
  type Icon,
} from '@phosphor-icons/react';
import { activeRide } from '@/lib/ride';
import { AUTHOR } from '@/lib/site';
import { cn } from '@/lib/utils';
import { CodeInput } from './code-input';
import { Consent, resetConsent } from './consent';
import { Mark } from './ui';

const W = 'mx-auto w-full max-w-[1200px] px-5 sm:px-8';
const SKY = 'text-[#8ab4f8]';
const d = (ms: number) => ({ '--d': ms }) as CSSProperties;

const STEPS = [
  { clip: 'plan', title: 'Pick the spot', text: 'Search any place. You get a 4-character code.' },
  { clip: 'join', title: 'Friends type the code', text: 'Or scan your QR. No app, no account.' },
  { clip: 'ride', title: 'Ride', text: 'Turns read aloud. The whole crew on one map.' },
];

const TABS: { clip: string; icon: Icon; title: string; text: string }[] = [
  { clip: 'crew', icon: PersonSimpleBikeIcon, title: 'Who’s behind', text: 'Gaps measured along the road, with each rider’s speed and ETA.' },
  { clip: 'signal', icon: HandIcon, title: 'One-tap signals', text: 'Wait up, fuel, chai, help. Read aloud to the whole crew.' },
  { clip: 'meet', icon: FlagIcon, title: 'Meet point', text: 'Drop a pin and everyone’s route passes through it.' },
  { clip: 'qr', icon: QrCodeIcon, title: 'QR join', text: 'Friends scan your screen and they are in.' },
  { clip: 'summary', icon: GaugeIcon, title: 'Ride summary', text: 'Distance, moving time, average and top speed.' },
];

const FREE: [Icon, string][] = [
  [MapTrifoldIcon, 'Live crew map'],
  [PersonSimpleBikeIcon, 'Who’s behind'],
  [SpeakerHighIcon, 'Voice turns'],
  [CompassIcon, 'Compass & speed'],
  [HandIcon, 'One-tap signals'],
  [FlagIcon, 'Meet point'],
  [GasPumpIcon, 'Fuel & chai ahead'],
  [QrCodeIcon, 'QR join'],
  [UsersThreeIcon, 'Rider limit'],
  [BatteryLowIcon, 'Battery heads-up'],
  [PhoneIcon, 'Call 112 on Help'],
  [GaugeIcon, 'Ride summary'],
  [MoonIcon, 'Auto night mode'],
  [GlobeHemisphereEastIcon, 'Satellite & rain radar'],
  [EyeSlashIcon, 'Hide code'],
  [BrowserIcon, 'No install'],
];

const RM = '(prefers-reduced-motion: reduce)';
/** Server and first paint assume reduced motion, so nothing plays before we know. */
function useStill() {
  return useSyncExternalStore(
    (f) => {
      const m = matchMedia(RM);
      m.addEventListener('change', f);
      return () => m.removeEventListener('change', f);
    },
    () => matchMedia(RM).matches,
    () => true,
  );
}

function useOnScreen<T extends Element>() {
  const ref = useRef<T>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return [ref, on] as const;
}

/** Muted looping clip: plays only on screen, never under reduced motion (the poster stays). */
function Loop({ clip, mobile, className }: { clip: string; mobile?: string; className?: string }) {
  const [ref, on] = useOnScreen<HTMLVideoElement>();
  const still = useStill();
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (on && !still) v.play().catch(() => {});
    else v.pause();
  }, [on, still, ref]);
  return (
    <video ref={ref} className={className} poster={`/videos/${clip}.jpg`} muted loop playsInline preload="metadata" aria-hidden>
      {mobile && <source src={`/videos/${mobile}.mp4`} media="(max-width: 767px)" type="video/mp4" />}
      <source src={`/videos/${clip}.mp4`} type="video/mp4" />
    </video>
  );
}

function Phone({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('mx-auto w-full max-w-[280px] rounded-[38px] border border-white/15 bg-black p-[7px] shadow-[0_40px_100px_-30px_rgb(0_0_0/0.9)]', className)}>
      <div className="aspect-[480/1038] overflow-hidden rounded-[31px] bg-[#111]">{children}</div>
    </div>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="mb-4 text-[13px] font-medium uppercase tracking-[0.14em] text-white/45">{children}</p>;
}

const pill =
  'inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-[15px] font-medium transition duration-200 hover:-translate-y-px active:translate-y-0 active:scale-[0.98]';

export function Landing() {
  return (
    <div className="landing min-h-dvh bg-[#07090d] text-white selection:bg-[#8ab4f8] selection:text-[#07090d]">
      <Hero />
      <main>
        <How />
        <Features />
        <Free />
        <Close />
      </main>
      <Footer />
      <Consent />
    </div>
  );
}

function Nav() {
  return (
    <header className="absolute inset-x-0 top-0 z-20">
      <div className={cn(W, 'flex h-16 items-center justify-between sm:h-20')}>
        <Link href="/" className="flex items-center gap-2" aria-label="here bro, home">
          <Mark size={28} />
          <span className="text-[20px] font-medium tracking-[-0.01em]">here bro</span>
        </Link>
        <nav className="hidden items-center gap-8 text-[14px] text-white/65 md:flex">
          {[['#how', 'How it works'], ['#features', 'Features'], ['#free', 'Free']].map(([h, t]) => (
            <a key={h} href={h} className="transition hover:text-white">{t}</a>
          ))}
        </nav>
        <Link href="/plan" className="inline-flex h-10 items-center rounded-full border border-white/20 bg-white/10 px-4 text-[14px] font-medium transition hover:bg-white/20 active:scale-[0.98]">
          Start a ride
        </Link>
      </div>
    </header>
  );
}

function Hero() {
  const room = useSyncExternalStore(() => () => {}, () => activeRide()?.room ?? null, () => null);
  return (
    <section className="relative isolate flex min-h-[100svh] flex-col overflow-hidden">
      <Loop clip="hero" mobile="hero-m" className="absolute inset-0 -z-20 size-full object-cover" />
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgb(7_9_13/0.75)_0%,rgb(7_9_13/0.1)_28%,rgb(7_9_13/0.5)_58%,#07090d_96%)]" />
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(70%_60%_at_0%_100%,rgb(7_9_13/0.85),transparent)]" />
      <div className="absolute inset-0 -z-10 bg-[#07090d]/45 md:bg-[linear-gradient(90deg,rgb(7_9_13/0.8),rgb(7_9_13/0.25)_55%,transparent)]" />
      <Nav />
      <div className={cn(W, 'mt-auto pb-10 pt-28 sm:pb-16')}>
        {room && (
          <Link href={`/r/${room}`} className="rise mb-6 inline-flex h-10 items-center gap-2 rounded-full bg-[#188038] px-4 text-[14px] font-medium transition hover:brightness-110">
            <span className="size-2 animate-pulse rounded-full bg-white" /> Ride in progress · Back to it <ArrowRightIcon size={16} />
          </Link>
        )}
        <p className="rise mb-5 flex flex-wrap gap-x-4 text-[13px] font-medium uppercase tracking-[0.14em] text-white/60" style={d(0)}>
          <span className={SKY}>Free</span>
          <span>No install</span>
          <span>No sign-up</span>
        </p>
        <h1 className="rise font-serif text-[56px] leading-[0.92] tracking-[-0.02em] sm:text-[88px] lg:text-[112px]" style={d(80)}>
          Ride together.
          <br />
          <em className={SKY}>No calls, bro.</em>
        </h1>
        <p className="rise mt-5 max-w-[36ch] text-[17px] leading-[26px] text-white/70 sm:text-[19px] sm:leading-[28px]" style={d(160)}>
          One live map for the whole crew. See who’s behind, hear every turn, send “wait up” with one tap.
        </p>
        <Choice />
      </div>
    </section>
  );
}

/** The two ways in: lead a ride, or join one with a code. */
function Choice() {
  return (
    <div
      id="join"
      className="night rise mt-8 grid max-w-[760px] scroll-mt-24 gap-px overflow-hidden rounded-[28px] border border-white/12 bg-white/12 [--color-bad:#f28b82] sm:grid-cols-2"
      style={d(240)}
    >
      <div className="flex flex-col bg-[#0b0f16]/90 p-5 sm:p-6">
        <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-white/50">Leading the ride</p>
        <p className="mt-1 text-[15px] text-white/80">Pick the spot, share a code.</p>
        <Link href="/plan" className={cn(pill, 'mt-4 w-full bg-white text-[#07090d] hover:bg-[#e8f0fe] sm:mt-auto')}>
          Start a ride <ArrowRightIcon size={18} weight="bold" />
        </Link>
      </div>
      <div className="bg-[#0b0f16]/90 p-5 pb-3 sm:p-6 sm:pb-4">
        <p className="text-[13px] font-medium uppercase tracking-[0.12em] text-white/50">Got a code</p>
        <p className="mt-1 text-[15px] text-white/80">Type the 4 characters a friend sent.</p>
        <CodeInput className="mt-4" />
      </div>
    </div>
  );
}

function How() {
  return (
    <section id="how" className="scroll-mt-8 py-24 sm:py-32">
      <div className={W}>
        <Eyebrow>How it works</Eyebrow>
        <h2 className="font-serif text-[44px] leading-[0.95] tracking-[-0.01em] sm:text-[72px]">
          Three steps. <em className="text-white/45">Zero calls.</em>
        </h2>
        <ol className="-mx-5 mt-12 flex snap-x snap-mandatory gap-5 overflow-x-auto px-5 pb-4 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-8 sm:overflow-visible sm:px-0">
          {STEPS.map((s, i) => (
            <li key={s.clip} className="w-[72%] shrink-0 snap-center sm:w-auto">
              <Phone>
                <Loop clip={s.clip} className="size-full object-cover" />
              </Phone>
              <div className="mx-auto mt-6 max-w-[280px]">
                <p className="flex items-baseline gap-3">
                  <span className={cn('font-serif text-[30px] leading-none', SKY)}>0{i + 1}</span>
                  <span className="text-[18px] font-medium">{s.title}</span>
                </p>
                <p className="mt-2 text-[15px] leading-[22px] text-white/60">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/** Tabs advance when their clip ends; hover or focus holds; reduced motion shows stills and waits for a tap. */
function Features() {
  const [i, setI] = useState(0);
  const [hold, setHold] = useState(false);
  const [box, on] = useOnScreen<HTMLDivElement>();
  const still = useStill();
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (on && !still && !hold) v.play().catch(() => {});
    else v.pause();
  }, [i, on, still, hold]);
  const tab = TABS[i];

  return (
    <section id="features" className="scroll-mt-8 py-24 sm:py-32">
      <div className={W}>
        <div
          ref={box}
          onPointerEnter={() => setHold(true)}
          onPointerLeave={() => setHold(false)}
          onFocus={() => setHold(true)}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHold(false)}
          className="grid gap-8 overflow-hidden rounded-[36px] border border-white/10 bg-[radial-gradient(120%_80%_at_100%_0%,#13233f,transparent_60%),#0b0f16] p-5 sm:p-10 lg:grid-cols-[1fr_auto] lg:grid-rows-[auto_1fr] lg:gap-x-16 lg:gap-y-10 lg:p-14"
        >
          <div>
            <Eyebrow>On the ride</Eyebrow>
            <h2 className="font-serif text-[44px] leading-[0.95] tracking-[-0.01em] sm:text-[64px]">
              Eyes on the road. <em className="text-white/45">The app talks.</em>
            </h2>
          </div>
          <div role="tablist" aria-label="Ride features" className="grid content-end gap-1 lg:col-start-1 lg:row-start-2">
            {TABS.map((t, k) => (
              <button
                key={t.clip}
                role="tab"
                id={`tab-${t.clip}`}
                aria-selected={k === i}
                aria-controls="feature-clip"
                onClick={() => setI(k)}
                className={cn('relative overflow-hidden rounded-[18px] px-4 py-3 text-left transition', k === i ? 'bg-white/[0.07]' : 'hover:bg-white/[0.04]')}
              >
                <span className="flex items-center gap-3">
                  <t.icon size={22} weight={k === i ? 'fill' : 'regular'} className={k === i ? SKY : 'text-white/50'} />
                  <span className={cn('text-[17px] font-medium', k === i ? 'text-white' : 'text-white/60')}>{t.title}</span>
                </span>
                {k === i && <span className="mt-1 block pl-[34px] text-[15px] leading-[22px] text-white/60">{t.text}</span>}
                {k === i && !still && (
                  <span className="absolute inset-x-4 bottom-0 h-[2px] overflow-hidden rounded-full bg-white/10">
                    <span ref={bar} className="block h-full origin-left scale-x-0 bg-[#8ab4f8] transition-transform duration-300 ease-linear" />
                  </span>
                )}
              </button>
            ))}
          </div>
          <div id="feature-clip" role="tabpanel" aria-labelledby={`tab-${tab.clip}`} className="row-start-2 lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <Phone className="max-w-[300px]">
              <video
                key={tab.clip}
                ref={video}
                className="size-full object-cover"
                poster={`/videos/${tab.clip}.jpg`}
                src={`/videos/${tab.clip}.mp4`}
                muted
                playsInline
                preload="metadata"
                aria-label={tab.title}
                onTimeUpdate={(e) => {
                  const v = e.currentTarget;
                  if (bar.current && v.duration) bar.current.style.transform = `scaleX(${v.currentTime / v.duration})`;
                }}
                onEnded={() => setI((k) => (k + 1) % TABS.length)}
              />
            </Phone>
          </div>
        </div>
      </div>
    </section>
  );
}

function Free() {
  return (
    <section id="free" className="scroll-mt-8 py-24 sm:py-32">
      <div className={W}>
        <Eyebrow>Price</Eyebrow>
        <h2 className="font-serif text-[88px] leading-[0.85] tracking-[-0.03em] sm:text-[160px]">
          ₹0<em className="text-[0.45em] tracking-[-0.01em] text-white/45"> for every feature.</em>
        </h2>
        <p className="mt-6 max-w-[44ch] text-[17px] leading-[26px] text-white/65">
          No ads, no account, nothing sold. Your location goes to your crew only, and only while the ride is open.
        </p>
        <ul className="mt-12 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {FREE.map(([I, t]) => (
            <li key={t} className="flex items-center gap-3 rounded-[20px] border border-white/10 bg-white/[0.03] p-4 transition hover:-translate-y-0.5 hover:border-white/20 hover:bg-white/[0.06]">
              <I size={22} className={cn('shrink-0', SKY)} />
              <span className="min-w-0 flex-1 text-[15px] font-medium leading-5">{t}</span>
              <span className="hidden rounded-full bg-[#188038]/25 px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#81c995] sm:inline">Free</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Close() {
  return (
    <section className="relative isolate overflow-hidden py-32 sm:py-44">
      <Loop clip="hero" mobile="hero-m" className="absolute inset-0 -z-20 size-full object-cover opacity-60" />
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,#07090d_0%,rgb(7_9_13/0.4)_40%,rgb(7_9_13/0.6)_70%,#07090d_100%)]" />
      <div className={cn(W, 'text-center')}>
        <h2 className="mx-auto max-w-[14ch] font-serif text-[52px] leading-[0.95] tracking-[-0.02em] sm:text-[88px]">
          Next ride, <em className={SKY}>nobody gets left behind.</em>
        </h2>
        <div className="mt-10 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/plan" className={cn(pill, 'bg-white text-[#07090d] hover:bg-[#e8f0fe]')}>
            Start a ride <ArrowRightIcon size={18} weight="bold" />
          </Link>
          <a href="#join" className={cn(pill, 'border border-white/25 bg-white/5 hover:bg-white/15')}>
            Join with a code
          </a>
        </div>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-white/10">
      <div className={cn(W, 'flex flex-col gap-8 py-10 sm:flex-row sm:items-center sm:justify-between')}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-4 self-start sm:self-auto">
          {/* rel="me": these profiles are the maker's own, so search engines tie them together */}
          <a href={AUTHOR.url} target="_blank" rel="me noopener" className="group flex items-center gap-3">
            <Image src="/ashusnapx.jpg" alt={AUTHOR.name} width={48} height={48} className="rounded-full ring-2 ring-white/15 transition group-hover:scale-105 group-hover:ring-[#8ab4f8]" />
            <span>
              <span className="block text-[13px] text-white/50">Built by {AUTHOR.name} · {AUTHOR.jobTitle}</span>
              <span className="flex items-center gap-1 text-[17px] font-medium group-hover:underline">
                @{AUTHOR.handle} <ArrowUpRightIcon size={16} />
              </span>
            </span>
          </a>
          <a href={AUTHOR.hire} target="_blank" rel="me noopener" className="inline-flex h-11 items-center gap-1.5 rounded-full border border-white/20 px-4 text-[14px] font-medium transition hover:border-[#8ab4f8] hover:bg-white/5 active:scale-[0.98]">
            Hire me <ArrowUpRightIcon size={14} />
          </a>
        </div>
        <div className="-mx-3 flex items-center gap-1 text-[14px] text-white/60">
          <Link href="/plan" className="rounded-full px-3 py-3 transition hover:bg-white/10 hover:text-white">Start a ride</Link>
          <a href="#join" className="rounded-full px-3 py-3 transition hover:bg-white/10 hover:text-white">Join</a>
          <button onClick={resetConsent} className="rounded-full px-3 py-3 transition hover:bg-white/10 hover:text-white">Cookies</button>
        </div>
      </div>
      <p className={cn(W, 'text-[12px] leading-5 text-white/55')}>
        Map data © OpenStreetMap contributors · Tiles OpenFreeMap · Routing Valhalla · Search Photon · Faces Lorelei by Lisa Wischofsky (CC0) · v{process.env.APP_VERSION}
      </p>
      <div aria-hidden className="pointer-events-none mt-6 select-none overflow-hidden">
        <p className="mb-[-0.2em] whitespace-nowrap bg-[linear-gradient(180deg,rgb(138_180_248/0.5)_0%,rgb(138_180_248/0.12)_45%,transparent_78%)] bg-clip-text text-center font-serif text-[29vw] leading-[0.9] tracking-[-0.04em] text-transparent">
          here <em>bro</em>
        </p>
      </div>
    </footer>
  );
}
