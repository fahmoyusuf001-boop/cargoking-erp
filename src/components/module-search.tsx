"use client";

import { usePathname } from "next/navigation";
import { searchAction } from "@/lib/module-search";

export function ModuleSearch({ home }: { home: string }) {
  const path = usePathname() || "/";
  return (
    <form className="search" action={searchAction(path, home)} method="get">
      <input name="find" placeholder="Search BL or container" aria-label="Search" />
      <button className="btn" type="submit">Search</button>
    </form>
  );
}
