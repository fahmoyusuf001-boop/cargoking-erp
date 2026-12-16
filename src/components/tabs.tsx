import Link from "next/link";

export function Tabs({ tabs, plain }: { tabs: { href: string; label: string; count?: number; active: boolean }[]; plain?: boolean }) {
  return (
    <div className="tabs">
      {tabs.map((tab) => {
        const className = tab.active ? "tab on" : "tab";
        const body = <>{tab.label}{typeof tab.count === "number" ? <span className="count">{tab.count}</span> : null}</>;
        return plain
          ? <a key={tab.href} href={tab.href} className={className} aria-current={tab.active ? "page" : undefined}>{body}</a>
          : <Link key={tab.href} href={tab.href} className={className}>{body}</Link>;
      })}
    </div>
  );
}
