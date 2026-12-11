import Link from "next/link";

export function Tabs({ tabs }: { tabs: { href: string; label: string; count?: number; active: boolean }[] }) {
  return (
    <div className="tabs">
      {tabs.map((tab) => (
        <Link key={tab.href} href={tab.href} className={tab.active ? "tab on" : "tab"}>
          {tab.label}
          {typeof tab.count === "number" ? <span className="count">{tab.count}</span> : null}
        </Link>
      ))}
    </div>
  );
}
