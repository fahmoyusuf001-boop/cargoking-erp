import type { ReactNode } from "react";

/** Open a file or PDF in a new tab. The ERP page stays where it is. */
export function DocLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <a href={href} className={className} target="_blank" rel="noopener">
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
