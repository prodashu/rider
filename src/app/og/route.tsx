import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import type { NextRequest } from 'next/server';
import sharp from 'sharp';
import { AUTHOR, clip } from '@/lib/site';

// Share cards (1200x630) for the landing page, /plan and ride invites. Same look as the landing hero.
// Literal paths on purpose: a path built in a helper makes the build trace the whole project.
const assets = Promise.all([
  readFile(join(process.cwd(), 'assets/og/roboto-latin-500-normal.woff')),
  readFile(join(process.cwd(), 'assets/og/roboto-latin-700-normal.woff')),
  readFile(join(process.cwd(), 'assets/og/instrument-serif-latin-400-normal.woff')),
  readFile(join(process.cwd(), 'assets/og/instrument-serif-latin-400-italic.woff')),
  readFile(join(process.cwd(), 'assets/og/noto-sans-devanagari-devanagari-700-normal.woff')), // Hindi names and places
  readFile(join(process.cwd(), 'public/videos/hero.jpg')),
  readFile(join(process.cwd(), 'public/icon.svg')),
  readFile(join(process.cwd(), 'public/ashusnapx.jpg')),
]);
assets.catch(() => {}); // a missing file fails the request below, never the module load

const BLUE = '#8ab4f8';
const url = (b: Buffer, type: string) => `data:${type};base64,${b.toString('base64')}`;

// Big serif headline: shrink long place names so they stay on two lines.
const size = (s: string) => (s.length <= 14 ? 112 : s.length <= 24 ? 92 : s.length <= 40 ? 74 : 60);

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const kind = q.get('t');
  const [r500, r700, serif, serifI, deva, map, mark, face] = await assets;

  let kicker = 'Group ride tracker for bikers';
  let head = 'Ride together.';
  let accent = 'No calls, bro.';
  let sub = 'Live crew map, who is falling behind, voice turn-by-turn and one-tap signals.';
  let code = '';
  if (kind === 'plan') {
    kicker = 'Start a group ride';
    head = 'Pick a place.';
    accent = 'Share one code.';
    sub = 'The crew joins in one tap and rides on one live map.';
  } else if (kind === 'invite') {
    const c = (q.get('c') || '').toUpperCase();
    code = /^[A-Z0-9]{4,16}$/.test(c) ? c : '';
    const place = clip(q.get('n'), 60);
    const by = clip(q.get('by'), 24);
    kicker = by ? `${by} invited you` : "You're invited";
    head = place ? 'Ride to' : 'Join the ride.';
    accent = place;
    sub = 'Tap the link to join. Live map, voice navigation, no calls.';
  }
  const invite = kind === 'invite' && accent;

  const png = new ImageResponse(
    (
      <div style={{ width: 1200, height: 630, display: 'flex', position: 'relative', background: '#07090d', color: '#e8eaed', fontFamily: 'Roboto' }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url(map, 'image/jpeg')} width={1088} height={680} alt="" style={{ position: 'absolute', left: 200, top: -40 }} />
        <div
          style={{
            position: 'absolute', left: 0, top: 0, width: 1200, height: 630, display: 'flex', // satori ignores `inset`
            background: 'linear-gradient(90deg, #07090d 0%, #07090d 20%, rgba(7,9,13,0.9) 42%, rgba(7,9,13,0.4) 66%, rgba(7,9,13,0.08) 100%)',
          }}
        />
        <div style={{ position: 'absolute', left: 0, top: 490, width: 1200, height: 140, display: 'flex', background: 'linear-gradient(0deg, rgba(7,9,13,0.9), rgba(7,9,13,0))' }} />

        <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: '100%', padding: '56px 72px 52px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url(mark, 'image/svg+xml')} width={44} height={44} alt="" />
            <div style={{ fontSize: 30, fontWeight: 700, letterSpacing: -0.5 }}>Here Bro</div>
            <div style={{ marginLeft: 8, display: 'flex', padding: '6px 14px', borderRadius: 99, background: '#188038', fontSize: 20, fontWeight: 500, color: '#fff' }}>Free</div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', maxWidth: invite ? 760 : 700 }}>
            <div style={{ fontSize: 26, fontWeight: 500, color: BLUE, textTransform: 'uppercase', letterSpacing: 2.5 }}>{kicker}</div>
            <div style={{ display: 'flex', flexDirection: 'column', fontFamily: 'Instrument Serif', marginTop: 18, lineHeight: 1 }}>
              <div style={{ fontSize: invite ? 64 : 112, color: invite ? '#bdc1c6' : '#fff', letterSpacing: -1 }}>{head}</div>
              {accent && (
                <div style={{ fontSize: invite ? size(accent) : 112, fontStyle: 'italic', color: BLUE, letterSpacing: -1, marginTop: invite ? 6 : 0, lineClamp: 2, display: 'block' }}>
                  {accent}
                </div>
              )}
            </div>
            <div style={{ marginTop: 26, fontSize: 28, lineHeight: 1.35, color: '#bdc1c6', maxWidth: 580 }}>{sub}</div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            {code ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ fontSize: 22, fontWeight: 500, color: '#9aa0a6', marginRight: 8, textTransform: 'uppercase', letterSpacing: 2 }}>Code</div>
                {Array.from(code).map((ch, i) => (
                  <div
                    key={i}
                    style={{ width: 56, height: 64, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 12, background: '#1a73e8', fontSize: 36, fontWeight: 700, color: '#fff' }}
                  >
                    {ch}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ fontSize: 24, fontWeight: 500, color: '#9aa0a6' }}>No install · No sign-up · Works in the browser</div>
            )}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url(face, 'image/jpeg')} width={40} height={40} alt="" style={{ borderRadius: 99 }} />
              <div style={{ fontSize: 22, fontWeight: 500, color: '#bdc1c6' }}>{`by @${AUTHOR.handle}`}</div>
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: 'Roboto', data: r500, weight: 500, style: 'normal' },
        { name: 'Roboto', data: r700, weight: 700, style: 'normal' },
        { name: 'Instrument Serif', data: serif, weight: 400, style: 'normal' },
        { name: 'Instrument Serif', data: serifI, weight: 400, style: 'italic' },
        { name: 'Noto Sans Devanagari', data: deva, weight: 700, style: 'normal' },
      ],
    },
  );
  // JPEG, not the PNG satori makes: a map photo as PNG is ~770 KB, over what WhatsApp will preview.
  const jpg = await sharp(Buffer.from(await png.arrayBuffer())).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  return new Response(new Uint8Array(jpg), {
    headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=86400, s-maxage=31536000, immutable' },
  });
}
