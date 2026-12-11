'use client';
import { useEffect, useMemo } from 'react';
import { encode } from 'uqr';
import { CodeText } from './code-text';
import { btn } from './ui';

/** Scan-to-join: the ride link as a QR code, big enough to scan from a phone held at arm's length. */
export function QrDialog({ url, room, onClose }: { url: string; room: string; onClose: () => void }) {
  const d = useMemo(() => {
    const { data } = encode(url, { border: 2 });
    let p = '';
    data.forEach((row, y) => row.forEach((on, x) => on && (p += `M${x} ${y}h1v1h-1z`)));
    return { p, n: data.length };
  }, [url]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', esc);
    return () => removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div role="dialog" aria-modal aria-label="Ride QR code" onClick={onClose} className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-6">
      <div onClick={(e) => e.stopPropagation()} className="sheet-in w-full max-w-[340px] rounded-[28px] bg-surface p-6 text-center shadow-e2">
        <svg viewBox={`0 0 ${d.n} ${d.n}`} className="mx-auto aspect-square w-full max-w-[260px] rounded-[16px] bg-white" shapeRendering="crispEdges" role="img" aria-label="QR code to join this ride">
          <path d={d.p} fill="#202124" />
        </svg>
        <p className="mt-4 text-[14px] text-mute">Scan with the phone camera</p>
        <p className="mt-1 text-[34px] font-medium leading-10 tracking-[0.2em] text-ink"><CodeText room={room} /></p>
        <button autoFocus onClick={onClose} className={`${btn.tonal} mt-5 w-full`}>
          Done
        </button>
      </div>
    </div>
  );
}
