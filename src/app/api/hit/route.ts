import { count } from '@/lib/stats';

// One page view from a visitor who allowed the cookie. ?d=1: first visit today, ?n=1: first visit ever.
// shortcut: per-IP cap only; counts can be inflated by someone determined. Fine for a usage gauge.
const seen = new Map<string, { n: number; start: number }>();

export async function POST(req: Request) {
  const ip = (req.headers.get('x-forwarded-for')?.split(',')[0] || req.headers.get('x-real-ip') || 'direct').trim();
  const now = Date.now();
  let s = seen.get(ip);
  if (!s || now - s.start > 3600e3) {
    if (seen.size > 10_000) seen.clear();
    s = { n: 0, start: now };
    seen.set(ip, s);
  }
  if (++s.n > 120) return new Response(null, { status: 429 });
  const q = new URL(req.url).searchParams;
  count('views');
  if (q.get('d') === '1') count('visitors');
  if (q.get('n') === '1') count('newVisitors');
  return new Response(null, { status: 204 });
}
