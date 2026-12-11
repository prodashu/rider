import { useState, type ReactNode, type Ref } from 'react';
import { Minus, Plus } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import { Avatar as AvatarRoot, AvatarFallback, AvatarImage, face } from './avatar';

/** Three riders on one dotted road: the whole product in a 24px mark. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <rect width="64" height="64" rx="18" fill="#1a73e8" />
      <path d="M14 46c8-2 10-12 18-14s10-10 18-12" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeDasharray="0.1 8.5" />
      <circle cx="14" cy="46" r="6.5" fill="#fff" />
      <circle cx="32" cy="32" r="6.5" fill="#fff" />
      <circle cx="50" cy="18" r="6.5" fill="#fbbc04" />
    </svg>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="flex items-center gap-2">
      <Mark size={size} />
      <span className="text-[22px] font-medium tracking-[-0.01em] text-ink">here bro</span>
    </span>
  );
}

/** A rider's drawn face on their colour, so the colour still says who is who on the map. */
export function Avatar({ name, color, size = 40, ring, className }: { name: string; color: string; size?: number; ring?: boolean; className?: string }) {
  return (
    <AvatarRoot
      className={cn(ring && 'ring-2 ring-blue ring-offset-2 ring-offset-surface', className)}
      style={{ width: size, height: size, background: color }}
      aria-hidden
    >
      <AvatarImage src={face(name)} alt="" />
      <AvatarFallback />
    </AvatarRoot>
  );
}

/**
 * Google-Maps-style surface: bottom sheet on phones (10px top corners, grab handle),
 * full-height left panel from lg up (408px, the width Google Maps desktop uses).
 */
export function Sheet({
  children, label, card, sheetRef,
}: {
  children: ReactNode;
  label: string;
  /** lg+: a floating card under the search pill instead of the full-height panel. */
  card?: boolean;
  sheetRef?: Ref<HTMLElement>;
}) {
  return (
    <section
      ref={sheetRef}
      aria-label={label}
      className={`sheet-in absolute inset-x-0 bottom-0 z-10 max-h-[78dvh] overflow-y-auto overscroll-contain rounded-t-[10px] bg-surface pb-[max(16px,env(safe-area-inset-bottom))] shadow-e2 [scrollbar-width:none] ${
        card
          ? 'lg:bottom-auto lg:left-4 lg:right-auto lg:top-[76px] lg:w-[376px] lg:rounded-[16px] lg:pb-4 lg:shadow-pill'
          : 'lg:inset-y-0 lg:left-0 lg:right-auto lg:max-h-none lg:w-[408px] lg:rounded-none lg:pt-[80px]'
      }`}
    >
      <div className="sticky top-0 z-[1] flex justify-center bg-surface pb-1 pt-2 lg:hidden" aria-hidden>
        <span className="h-1 w-8 rounded-full bg-line" />
      </div>
      {children}
    </section>
  );
}

export const btn = {
  primary:
    'inline-flex h-12 items-center justify-center gap-2 rounded-full bg-blue px-6 text-[15px] font-medium text-white shadow-e1 transition hover:brightness-110 active:scale-[0.98] disabled:bg-sunk disabled:text-mute disabled:shadow-none',
  tonal:
    'inline-flex h-12 items-center justify-center gap-2 rounded-full bg-blue-soft px-5 text-[15px] font-medium text-blue transition hover:brightness-95 active:scale-[0.98]',
  outline:
    'inline-flex h-12 items-center justify-center gap-2 rounded-full border border-line bg-surface px-5 text-[15px] font-medium text-blue transition hover:bg-sunk active:scale-[0.98]',
  round:
    'grid size-12 place-items-center rounded-full bg-surface text-ink shadow-e2 transition active:scale-95',
};

/** Crew size: − / + or type it (2 to 40). Empty means no limit, the step below 2. */
export function LimitStepper({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  const n = text === '' ? null : Number(text);
  const ok = (v: number | null) => v === null || (v >= 2 && v <= 40);
  const set = (v: number | null) => {
    setText(v == null ? '' : String(v));
    onChange(v);
  };
  // No limit sits below 2, so + always starts a cap and − at 2 lifts it.
  const base = ok(n) ? n : value;
  const step = (d: 1 | -1) => set(base == null ? (d > 0 ? 2 : null) : base + d < 2 ? null : Math.min(40, base + d));
  return (
    <div className={`flex h-10 shrink-0 items-center rounded-full border ${ok(n) ? 'border-line' : 'border-bad'}`}>
      <button type="button" aria-label="Fewer riders" onClick={() => step(-1)} disabled={base == null} className="grid size-10 place-items-center rounded-full text-blue disabled:text-line">
        <Minus size={18} />
      </button>
      <input
        value={text}
        inputMode="numeric"
        placeholder="No limit"
        aria-label="Most riders, 2 to 40, empty for no limit"
        aria-invalid={!ok(n)}
        onChange={(e) => {
          const t = e.target.value.replace(/\D/g, '').slice(0, 2);
          setText(t);
          const v = t === '' ? null : Number(t);
          if (ok(v)) onChange(v); // "1" on the way to "12" waits for the next digit
        }}
        onBlur={() => !ok(n) && setText(value == null ? '' : String(value))}
        className="w-[68px] bg-transparent text-center text-[15px] font-medium tabular-nums text-ink outline-none placeholder:font-normal placeholder:text-mute"
      />
      <button type="button" aria-label="More riders" onClick={() => step(1)} disabled={base === 40} className="grid size-10 place-items-center rounded-full text-blue disabled:text-line">
        <Plus size={18} />
      </button>
    </div>
  );
}

/** Material outlined text field: floating label in the border. */
export function Field({
  id, label, value, onChange, onEnter, placeholder, autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onEnter?: () => void;
  placeholder?: string;
  autoComplete?: string;
}) {
  return (
    <div className="relative">
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className="peer h-14 w-full rounded-[4px] border border-[#80868b] bg-transparent px-4 text-[16px] text-ink outline-none transition placeholder:text-mute focus:border-2 focus:border-blue focus:px-[15px]"
      />
      <label htmlFor={id} className="absolute -top-2 left-3 bg-surface px-1 text-[12px] text-mute peer-focus:text-blue">
        {label}
      </label>
    </div>
  );
}
