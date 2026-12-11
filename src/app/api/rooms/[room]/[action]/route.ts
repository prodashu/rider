import { allowMiss, handle, liveRoom, subscribe, tripOf, validRoom } from '@/lib/rooms';

const MAX_BODY = 4096;

// GET /api/rooms/:room/trip — what a share code points to.
// GET /api/rooms/:room/stream — Server-Sent Events: snapshot, rider, signal, leave.
export async function GET(req: Request, ctx: RouteContext<'/api/rooms/[room]/[action]'>) {
  const { room, action } = await ctx.params;
  if (validRoom(room) && !liveRoom(room) && !allowMiss(clientOf(req)))
    return Response.json({ error: 'Too many wrong codes. Try again in 10 minutes.' }, { status: 429 });
  if (action === 'trip') {
    const t = tripOf(room);
    return t ? Response.json(t, { headers: { 'cache-control': 'no-store' } }) : Response.json({ error: 'No ride with that code' }, { status: 404 });
  }
  if (action !== 'stream') return Response.json({ error: 'not found' }, { status: 404 });
  if (!validRoom(room)) return Response.json({ error: 'bad room' }, { status: 400 });
  const enc = new TextEncoder();
  let unsub: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      const send = (event: string, data?: unknown) => {
        try {
          c.enqueue(enc.encode(event === 'ping' ? ': ping\n\n' : `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          unsub?.(); // stream already closed
        }
      };
      c.enqueue(enc.encode('retry: 3000\n\n'));
      unsub = subscribe(room, send);
      if (!unsub) {
        send('full', {});
        c.close();
        return;
      }
      req.signal.addEventListener('abort', () => {
        unsub?.();
        try { c.close(); } catch {}
      });
    },
    cancel() {
      unsub?.();
    },
  });
  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'x-accel-buffering': 'no',
    },
  });
}

// POST /api/rooms/:room/(trip|pos|signal|meet|leave)
export async function POST(req: Request, ctx: RouteContext<'/api/rooms/[room]/[action]'>) {
  const { room, action } = await ctx.params;
  let text = '';
  try {
    text = await readCapped(req, MAX_BODY);
  } catch {
    return Response.json({ error: 'body too large' }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }
  const r = handle(room, action, body);
  return r.status === 204 ? new Response(null, { status: 204 }) : Response.json({ error: r.error }, { status: r.status });
}

const clientOf = (req: Request) =>
  (req.headers.get('x-forwarded-for')?.split(',')[0] || req.headers.get('x-real-ip') || 'direct').trim();

async function readCapped(req: Request, max: number) {
  if (!req.body) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      throw new Error('too large');
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
