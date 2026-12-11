import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/site';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE}/plan`, changeFrequency: 'monthly', priority: 0.8 },
    { url: `${SITE}/llms.txt`, changeFrequency: 'monthly', priority: 0.3 },
  ];
}
