// Small JSON files in one data folder, so rides and stats survive a restart.
// shortcut: one Node process owns the folder (same limit as rooms.ts); several instances need a real database.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** On under the Next server or when DATA_DIR is set; off in unit tests so they never read or write real data. */
export const persistOn = () => !!(process.env.DATA_DIR || process.env.NEXT_RUNTIME);
const dir = () => process.env.DATA_DIR || join(process.cwd(), '.data');

/** A missing file gives the fallback. A corrupt one is moved aside to `.bad` (kept, never overwritten silently). */
export function load<T>(name: string, fallback: T): T {
  if (!persistOn()) return fallback;
  const f = join(/*turbopackIgnore: true*/ dir(), name);
  try {
    return JSON.parse(readFileSync(/*turbopackIgnore: true*/ f, 'utf8')) as T;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`[persist] ${name} unreadable, starting empty; kept as ${name}.bad`, e);
      try {
        renameSync(/*turbopackIgnore: true*/ f, `${f}.bad`);
      } catch {}
    }
    return fallback;
  }
}

/** Returns `save()`: writes at most once per `ms`. Write-then-rename, so a crash mid-write leaves the old file whole. */
export function saver(name: string, get: () => unknown, ms = 5000) {
  let t: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    t = undefined;
    const f = join(/*turbopackIgnore: true*/ dir(), name);
    try {
      mkdirSync(/*turbopackIgnore: true*/ dir(), { recursive: true });
      writeFileSync(/*turbopackIgnore: true*/ `${f}.tmp`, JSON.stringify(get()));
      renameSync(/*turbopackIgnore: true*/ `${f}.tmp`, f);
    } catch (e) {
      console.error(`[persist] ${name} not saved`, e); // the data stays in memory; the next change retries
    }
  };
  return { save: () => persistOn() && (t ??= setTimeout(flush, ms)), flush };
}
