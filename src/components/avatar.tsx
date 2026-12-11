'use client';
// shadcn/ui Avatar (new-york), copied in as shadcn intends, plus a drawn face per rider.
import * as React from 'react';
import * as AvatarPrimitive from '@radix-ui/react-avatar';
import { createAvatar } from '@dicebear/core';
import * as lorelei from '@dicebear/lorelei';
import { cn } from '@/lib/utils';

function Avatar({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Root>) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn('relative flex size-8 shrink-0 overflow-hidden rounded-full', className)}
      {...props}
    />
  );
}

function AvatarImage({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  return <AvatarPrimitive.Image data-slot="avatar-image" className={cn('aspect-square size-full', className)} {...props} />;
}

function AvatarFallback({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn('flex size-full items-center justify-center rounded-full', className)}
      {...props}
    />
  );
}

/** Same name, same face on every phone: the seed is the name, so no photo upload is needed. Lorelei art is CC0. */
const faces = new Map<string, string>();
export function face(name: string) {
  const seed = name.trim().toLowerCase() || '?';
  let uri = faces.get(seed);
  if (!uri) faces.set(seed, (uri = createAvatar(lorelei, { seed }).toDataUri()));
  return uri;
}

export { Avatar, AvatarImage, AvatarFallback };
