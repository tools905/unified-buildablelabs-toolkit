"use client";

import type React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

// A menu link that loads its page only when someone points at it (or tabs to it), not as soon as it's
// on screen. With every menu link preloading itself, each save set off a burst of ~25 page loads that
// could hold up the save itself until it timed out.
export function HoverLink({ href, onMouseEnter, onFocus, onTouchStart, ...props }: React.ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();
  const warm = () => router.prefetch(href);
  return (
    <Link
      href={href}
      prefetch={false}
      onMouseEnter={(event) => {
        warm();
        onMouseEnter?.(event);
      }}
      onFocus={(event) => {
        warm();
        onFocus?.(event);
      }}
      onTouchStart={(event) => {
        warm();
        onTouchStart?.(event);
      }}
      {...props}
    />
  );
}
