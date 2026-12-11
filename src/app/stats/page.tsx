import { Suspense } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { liveCounts } from '@/lib/rooms';
import { KINDS, lastDays, stats, total, type Kind } from '@/lib/stats';

export const metadata: Metadata = { title: 'Stats', robots: { index: false } };

const LABEL: Record<Kind, string> = {
  visitors: 'Visitors', newVisitors: 'New visitors', views: 'Page views', rides: 'Rides created', joins: 'Riders joined', signals: 'Signals sent', meets: 'Meet points',
};

export default function Page({ searchParams }: PageProps<'/stats'>) {
  return (
    <Suspense fallback={null}>
      <Stats searchParams={searchParams} />
    </Suspense>
  );
}

// Private: /stats?key=STATS_KEY. Without STATS_KEY set it is open in dev only.
async function Stats({ searchParams }: Pick<PageProps<'/stats'>, 'searchParams'>) {
  const { key } = await searchParams;
  const secret = process.env.STATS_KEY;
  if (secret ? key !== secret : process.env.NODE_ENV === 'production') notFound();

  const live = liveCounts();
  const spans = [['Today', total(1)], ['7 days', total(7)], ['30 days', total(30)]] as const;
  const days = lastDays(14);

  return (
    <main className="mx-auto max-w-[960px] px-4 py-8 text-ink sm:px-8">
      <h1 className="text-[28px]">Here Bro usage</h1>
      <p className="mt-1 text-[14px] text-mute">Visitors count only people who allowed the cookie. Rides and riders are counted for everyone, as totals.</p>

      <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[['On the road now', live.riders], ['Rides live now', live.rides], ['Screens open', live.watching], ['Codes in memory', live.codes]].map(([k, v]) => (
          <div key={k} className="rounded-[16px] bg-sunk p-4">
            <div className="text-[13px] text-mute">{k}</div>
            <div className="mt-1 text-[30px] font-medium tabular-nums">{v}</div>
          </div>
        ))}
      </section>

      <div className="mt-8 overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-[14px] tabular-nums">
          <thead className="text-mute">
            <tr className="border-b border-line">
              <th className="py-2 font-normal" />
              {spans.map(([s]) => <th key={s} className="py-2 text-right font-normal">{s}</th>)}
            </tr>
          </thead>
          <tbody>
            {KINDS.map((k) => (
              <tr key={k} className="border-b border-line">
                <td className="py-2.5">{LABEL[k]}</td>
                {spans.map(([s, t]) => <td key={s} className="py-2.5 text-right font-medium">{t[k]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="mt-10 text-[18px]">Last 14 days</h2>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[520px] text-left text-[14px] tabular-nums">
          <thead className="text-mute">
            <tr className="border-b border-line">
              <th className="py-2 font-normal">Day</th>
              {(['visitors', 'views', 'rides', 'joins'] as const).map((k) => <th key={k} className="py-2 text-right font-normal">{LABEL[k]}</th>)}
            </tr>
          </thead>
          <tbody>
            {days.map((d) => (
              <tr key={d} className="border-b border-line">
                <td className="py-2">{d}</td>
                {(['visitors', 'views', 'rides', 'joins'] as const).map((k) => <td key={k} className="py-2 text-right">{stats.days[d]?.[k] ?? 0}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
