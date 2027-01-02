"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

export function NavLink({ href, exact, children }: { href: string; exact?: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const [pending, setPending] = useState(false);
  const active = exact || href === "/" ? path === href : path === href || path.startsWith(`${href}/`);
  return (
    <Link href={href} prefetch={false} className={active ? "active" : pending ? "pending" : undefined} onClick={() => setPending(true)}>
      {children}
    </Link>
  );
}
