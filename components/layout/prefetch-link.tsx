"use client";

import Link, { type LinkProps } from "next/link";
import { useRouter } from "next/navigation";
import type { AnchorHTMLAttributes, ReactNode } from "react";

export interface PrefetchLinkProps
  extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">,
    LinkProps {
  children: ReactNode;
}

export function PrefetchLink({
  href,
  onMouseEnter,
  onFocus,
  children,
  ...rest
}: PrefetchLinkProps) {
  const router = useRouter();
  const target = typeof href === "string" ? href : href.pathname ?? "";

  function triggerPrefetch() {
    if (target) {
      router.prefetch(target);
    }
  }

  return (
    <Link
      href={href}
      onMouseEnter={(e) => {
        triggerPrefetch();
        onMouseEnter?.(e);
      }}
      onFocus={(e) => {
        triggerPrefetch();
        onFocus?.(e);
      }}
      {...rest}
    >
      {children}
    </Link>
  );
}
