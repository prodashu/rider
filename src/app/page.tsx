import type { Metadata, Viewport } from 'next';
import { Landing } from '@/components/landing';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export const viewport: Viewport = { themeColor: '#07090d', colorScheme: 'dark' };

export default function Page() {
  return <Landing />;
}
