"use client";

import type { ReactNode } from "react";
import { safeViewSrc } from "@/lib/file-download";

/** Open a file or PDF in a new tab, with Back, Download and Share on that page. */
export function DocLink({ href, className, children, name }: { href: string; className?: string; children: ReactNode; name?: string }) {
  const src = safeViewSrc(href);
  const view = src ? `/view?${new URLSearchParams({ src, ...(name ? { name } : {}) }).toString()}` : href;
  return (
    <a
      href={view}
      className={className}
      onClick={(event) => {
        if (!src) return;
        event.preventDefault();
        window.open(view, "_blank");
      }}
    >
      {children}
    </a>
  );
}

/** Excel and other downloads. A new tab keeps the office page in place. */
export function SheetLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <a href={href} className={className} target="_blank" rel="noopener">
      {children}
    </a>
  );
}

export function FileLink({ file }: { file: { id: string; fileName: string; missingNote?: string | null } }) {
  if (file.missingNote) return <span className="warn">{file.missingNote}</span>;
  return <DocLink href={`/api/attachments/${file.id}`}>{file.fileName}</DocLink>;
}
