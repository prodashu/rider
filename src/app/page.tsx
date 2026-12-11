import type { Metadata, Viewport } from 'next';
import { Landing } from '@/components/landing';
import { AUTHOR, DESCRIPTION, NAME, SITE } from '@/lib/site';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export const viewport: Viewport = { themeColor: '#07090d', colorScheme: 'dark' };

// Structured data for search engines and AI crawlers: the site, the app (free) and its maker.
const ld = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${SITE}/#website`, url: SITE, name: NAME, description: DESCRIPTION, inLanguage: 'en-IN', publisher: { '@id': `${SITE}/#maker` } },
    {
      '@type': 'WebApplication',
      '@id': `${SITE}/#app`,
      name: NAME,
      url: SITE,
      description: DESCRIPTION,
      applicationCategory: 'TravelApplication',
      operatingSystem: 'Any (runs in a web browser)',
      browserRequirements: 'Requires JavaScript and location access',
      isAccessibleForFree: true,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
      featureList: [
        'Live crew map',
        'Who is falling behind',
        'Voice turn-by-turn navigation',
        'One-tap signals: wait up, fuel, chai break, help',
        'Meet-up point',
        'Rider limit from 2 to 40',
        'Low-battery warning',
        'Ride summary',
        'Fuel, food, mechanic and hospital stops along the route',
        'Satellite, terrain and rain radar map views',
        'Compass and speedometer',
        'Call 112 from the Help signal',
      ],
      image: `${SITE}/og`,
      author: { '@id': `${SITE}/#maker` },
    },
    {
      '@type': 'Person',
      '@id': `${SITE}/#maker`,
      name: AUTHOR.name,
      alternateName: AUTHOR.handle,
      jobTitle: AUTHOR.jobTitle,
      url: AUTHOR.url,
      image: `${SITE}/ashusnapx.jpg`,
      sameAs: AUTHOR.sameAs,
    },
  ],
};

export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <Landing />
    </>
  );
}
