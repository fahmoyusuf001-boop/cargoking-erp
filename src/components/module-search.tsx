"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { searchAction } from "@/lib/module-search";

export function ModuleSearch({ home }: { home: string }) {
  const path = usePathname() || "/";
  const tab = useSearchParams().get("tab");
  const action = tab === "deposits" && (path.startsWith("/delivery") || path.startsWith("/accounting"))
    ? `${path.startsWith("/accounting") ? "/accounting" : "/delivery"}?tab=deposits`
    : searchAction(path, home);
  return (
    <form className="search" action={action} method="get">
      <input name="find" placeholder={path.startsWith("/transport") ? "Search BL, container or truck" : "Search BL or container"} aria-label="Search" />
      <button className="btn" type="submit">Search</button>
    </form>
  );
}
