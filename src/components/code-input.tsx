'use client';
import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CircleNotch } from '@phosphor-icons/react';
import { findTrip, tripPath } from '@/lib/ride';

/** Four boxes for a ride code. Types uppercase by itself and looks the ride up on the 4th character. */
export function CodeInput({ className = '' }: { className?: string }) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [focus, setFocus] = useState(false);
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const seq = useRef(0);

  async function look(c: string) {
    const n = ++seq.current; // only the latest lookup may update the UI
    setState({ busy: true });
    try {
      const trip = await findTrip(c);
      if (n !== seq.current) return;
      if (!trip) return setState({ error: `No ride with ${c}. Check the letter order with whoever shared it.` });
      if (trip.max != null && trip.riders >= trip.max) return setState({ error: `This ride is full (${trip.max} riders). Ask ${trip.by || 'the leader'} to raise the limit.` });
      router.push(tripPath(trip, trip.by));
    } catch (e) {
      if (n === seq.current) setState({ error: (e as Error).message.startsWith('HTTP') ? 'Couldn’t reach the server' : (e as Error).message });
    }
  }

  function change(v: string) {
    const c = v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    setCode(c);
    if (c.length === 4) void look(c);
    else {
      seq.current++;
      setState({});
    }
  }

  return (
    <div className={className}>
      <label className="relative flex w-max gap-2">
        {[0, 1, 2, 3].map((i) => {
          const active = focus && (i === code.length || (code.length === 4 && i === 3));
          return (
            <span
              key={i}
              className={`grid h-14 w-12 place-items-center rounded-[12px] border bg-surface text-[26px] font-medium tabular-nums text-ink transition ${
                state.error ? 'border-bad' : active ? 'border-2 border-blue' : 'border-line'
              }`}
            >
              {code[i] ?? (active ? <span className="h-7 w-0.5 animate-pulse bg-blue" /> : '')}
            </span>
          );
        })}
        {state.busy && <CircleNotch size={20} className="absolute -right-8 top-[18px] animate-spin text-blue" />}
        <input
          value={code}
          onChange={(e) => change(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setFocus(false)}
          onKeyDown={(e) => e.key === 'Enter' && code.length === 4 && void look(code)}
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
          maxLength={4}
          aria-label="Ride code, 4 letters and numbers"
          aria-invalid={!!state.error}
          className="absolute inset-0 cursor-text uppercase opacity-0"
        />
      </label>
      <p role="status" className={`mt-2 min-h-5 text-[13px] ${state.error ? 'text-bad' : 'text-mute'}`}>
        {state.error ?? ''}
      </p>
    </div>
  );
}
