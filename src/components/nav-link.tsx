"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, exact, children }: { href: string; exact?: boolean; children: React.ReactNode }) {
  const path = usePathname();
  const active = exact || href === "/" ? path === href : path === href || path.startsWith(`${href}/`);
  return (
    <Link href={href} prefetch className={active ? "active" : undefined}>
      {children}
    </Link>
  );
}
