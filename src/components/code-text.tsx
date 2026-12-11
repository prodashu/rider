'use client';
import { useSyncExternalStore } from 'react';
import { Eye, EyeSlash } from '@phosphor-icons/react';
import { fmtCode } from '@/lib/ride';

// One switch for every place the ride code shows (screen sharing, streaming, a stranger's glance).
const KEY = 'saath:hidecode';
const subs = new Set<() => void>();
const read = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

export function useHideCode() {
  const hidden = useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), read, () => false);
  const toggle = () => {
    try {
      localStorage.setItem(KEY, hidden ? '0' : '1');
    } catch {
      /* storage blocked: the switch won't stick */
    }
    subs.forEach((f) => f());
  };
  return [hidden, toggle] as const;
}

export function CodeText({ room }: { room: string }) {
  const [hidden] = useHideCode();
  return <>{hidden ? '••••' : fmtCode(room)}</>;
}

export function EyeToggle({ size = 18, className = '' }: { size?: number; className?: string }) {
  const [hidden, toggle] = useHideCode();
  return (
    <button type="button" onClick={toggle} aria-label={hidden ? 'Show code' : 'Hide code'} aria-pressed={hidden} className={`grid shrink-0 place-items-center rounded-full text-mute ${className}`}>
      {hidden ? <EyeSlash size={size} /> : <Eye size={size} />}
    </button>
  );
}
