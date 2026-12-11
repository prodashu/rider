import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/site';

export default function robots(): MetadataRoute.Robots {
  // Only the API is closed. Ride pages and /stats stay fetchable so link previews work; their noindex tag keeps them out of search.
  return { rules: { userAgent: '*', allow: '/', disallow: '/api/' }, sitemap: `${SITE}/sitemap.xml`, host: SITE };
}
