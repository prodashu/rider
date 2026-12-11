import { Suspense } from 'react';
import type { Metadata } from 'next';
import { connection } from 'next/server';
import { Join } from '@/components/join';
import { NAME, invite, share } from '@/lib/site';

// The link preview says who invited you, where to and the code: read from the share link itself (/r/CODE?n=…&by=…).
export async function generateMetadata({ params, searchParams }: PageProps<'/r/[room]'>): Promise<Metadata> {
  const [{ room }, q] = await Promise.all([params, searchParams]);
  const { title, description, image } = invite(room, q);
  return {
    title,
    description,
    robots: { index: false, follow: false }, // private ride codes
    ...share(`${title} · ${NAME}`, description, image),
  };
}

// The preview above needs this request's query, so mark the route dynamic on purpose; the page shell still prerenders.
async function PerRequest() {
  await connection();
  return null;
}

export default function Page() {
  return (
    <>
      <Suspense fallback={<div className="min-h-dvh bg-[#f4f2f3]" />}>
        <Join />
      </Suspense>
      <Suspense fallback={null}>
        <PerRequest />
      </Suspense>
    </>
  );
}
