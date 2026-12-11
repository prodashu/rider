import type { Metadata, Viewport } from 'next';
import { Instrument_Serif, Roboto } from 'next/font/google';
import { Providers } from '@/components/providers';
import { AUTHOR, DESCRIPTION, NAME, SITE, TITLE, share } from '@/lib/site';
import './globals.css';

// Roboto: what Google Maps mobile web renders (measured), and open-licensed (Apache 2.0).
const roboto = Roboto({ variable: '--font-roboto', subsets: ['latin'], weight: ['400', '500', '700'] });
// Instrument Serif: landing-page display type only, never in the riding UI.
const serif = Instrument_Serif({ variable: '--font-instrument', subsets: ['latin'], weight: '400', style: ['normal', 'italic'] });

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: TITLE, template: `%s · ${NAME}` },
  description: DESCRIPTION,
  applicationName: NAME,
  keywords: ['group ride app', 'bike ride tracker', 'motorcycle group ride', 'live location sharing', 'ride together', 'biker convoy app', 'Bangalore riders', 'free'],
  authors: [{ name: `${AUTHOR.name} (${AUTHOR.handle})`, url: AUTHOR.url }],
  creator: AUTHOR.name,
  publisher: AUTHOR.name,
  category: 'travel',
  ...share(TITLE, DESCRIPTION, { url: '/og', alt: 'Here Bro: ride together, no calls, bro. Free group ride tracker for bikers.' }),
  formatDetection: { telephone: false },
  appleWebApp: { capable: true, title: NAME, statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  themeColor: '#ffffff',
  viewportFit: 'cover',
  colorScheme: 'light',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${roboto.variable} ${serif.variable} h-full antialiased`}>
      <body className="min-h-full bg-surface font-sans text-ink">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
