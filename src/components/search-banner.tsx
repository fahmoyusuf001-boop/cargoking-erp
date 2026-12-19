import Link from "next/link";
import type { SearchNotice } from "@/lib/module-search";

export function SearchBanner({ notice }: { notice: SearchNotice | null }) {
  if (!notice) return null;
  return (
    <p className={notice.tone === "found" ? "flash good" : "flash bad"} role="status">
      {notice.text}
      {notice.href ? <> <Link href={notice.href}>{notice.hrefLabel || "Open"}</Link></> : null}
    </p>
  );
}
