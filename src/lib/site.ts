import type { Metadata } from 'next';

// Public origin for canonical links, the sitemap and share images. Vercel sets VERCEL_PROJECT_PRODUCTION_URL.
export const SITE =
  process.env.NEXT_PUBLIC_SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'http://localhost:3000');

export const NAME = 'Here Bro';
export const TITLE = 'Here Bro · Free group ride tracker for bikers';
export const DESCRIPTION =
  'Keep your bike crew together without phone calls: a live map of every rider, who is falling behind, voice turn-by-turn and one-tap signals. Free, no install, no sign-up.';

// The maker, as their own portfolio says.
export const AUTHOR = {
  name: 'Ashutosh Kumar',
  handle: 'ashusnapx',
  jobTitle: 'Generative AI Engineer',
  url: 'https://ashusnapx.vercel.app/',
  hire: 'https://www.linkedin.com/in/ashusnapx',
  sameAs: [
    'https://github.com/ashusnapx',
    'https://www.linkedin.com/in/ashusnapx',
    'https://dev.to/ashusnapx',
    'https://medium.com/@ashusnapx',
    'https://hashnode.com/@ashusnapx',
  ],
};

type Image = { url: string; alt: string };
/** Open Graph + X card tags for one page. Pages must set both: a child's openGraph replaces the parent's whole. */
export function share(title: string, description: string, image: Image, url?: string): Pick<Metadata, 'openGraph' | 'twitter'> {
  const images = [{ ...image, width: 1200, height: 630, type: 'image/jpeg' }];
  return {
    openGraph: { type: 'website', siteName: NAME, locale: 'en_IN', title, description, images, ...(url && { url }) },
    twitter: { card: 'summary_large_image', title, description, creator: `@${AUTHOR.handle}`, images },
  };
}

/** One line of untrusted text for a title or card: no control or bidi-override characters, at most `max` characters. */
export function clip(v: unknown, max: number) {
  const s = typeof v === 'string' ? v.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '').replace(/\s+/g, ' ').trim() : '';
  const a = Array.from(s); // by code point, so an emoji is never cut in half
  return a.length > max ? a.slice(0, max - 1).join('').trimEnd() + '…' : s;
}

type Query = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** What a ride link (/r/CODE?n=place&by=leader) says when shared: title, description and its card. */
export function invite(room: string, q: Query) {
  const code = /^[a-z0-9]{4,16}$/.test(room) ? room.toUpperCase() : '';
  const place = clip(one(q.n), 60);
  const by = clip(one(q.by), 24);
  const title =
    by && place ? `${by} invited you to ride to ${place}`
    : place ? `Ride to ${place} with the crew`
    : by ? `${by} invited you to a group ride`
    : 'Join the ride';
  const description = `${code ? `Ride code ${code}. ` : ''}Open the link to ride together on one live map with voice turn-by-turn. Free, no app, no sign-up.`;
  const p = new URLSearchParams({ t: 'invite' });
  if (code) p.set('c', code);
  if (place) p.set('n', place);
  if (by) p.set('by', by);
  return { title, description, image: { url: `/og?${p}`, alt: `${title}${code ? `, ride code ${code}` : ''}, on ${NAME}` } };
}
