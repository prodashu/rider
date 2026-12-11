import type { Metadata } from 'next';
import { Planner } from '@/components/plan';
import { NAME, share } from '@/lib/site';

const title = 'Start a group ride';
const description = 'Pick where the crew is riding, get a 4-character ride code and share it. Free, no sign-up.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/plan' },
  ...share(`${title} · ${NAME}`, description, { url: '/og?t=plan', alt: 'Start a group ride on Here Bro: pick a place, share one code.' }, '/plan'),
};

export default function Page() {
  return <Planner />;
}
