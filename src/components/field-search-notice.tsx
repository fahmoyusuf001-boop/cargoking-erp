import type { FieldSearchNotice } from "@/lib/field-loading-search";

/** Inline Field Loading search result. Full page links so the tab query actually reloads. */
export function FieldSearchNoticeList({ notices }: { notices: FieldSearchNotice[] }) {
  if (!notices.length) return null;
  return (
    <div className="field-search-notice">
      {notices.map((notice, index) => (
        <div key={`${notice.lines.join("|")}-${index}`} className={notice.red ? "flash bad" : "flash good"} role="status">
          {notice.lines.map((line) => <p key={line}>{line}</p>)}
          {notice.links.length ? (
            <p className="field-search-links">
              {notice.links.map((link) => <a key={link.href} href={link.href}>{link.label}</a>)}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}
