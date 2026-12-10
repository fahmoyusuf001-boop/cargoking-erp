import { redirect } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const links: { href: string; label: string }[] = [];
  if (can(user, "CLEARING", "view") || can(user, "ACCOUNTS", "view")) links.push({ href: "/updates", label: "Updates" });
  if (can(user, "ACCOUNTS", "view")) links.push({ href: "/accounting", label: "Accounting" });

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <div className="mark">CK</div>
          <div>
            <strong>CARGOKING</strong>
            <span>ERP</span>
          </div>
        </div>
        <nav className="nav">
          {links.map((link) => (
            <NavLink key={link.href} href={link.href}>
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="who">
          <b>{user.name}</b>
          {user.roleKeys.join(" · ")}
          <form action="/api/auth/logout" method="post">
            <button className="btn secondary tiny" style={{ marginTop: 8, color: "white", borderColor: "transparent" }} type="submit">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <div className="main">
        <header className="top">
          <form className="search" action="/updates" method="get">
            <input name="q" placeholder="Search BL or consignee" aria-label="Search" />
            <button className="btn" type="submit">
              Search
            </button>
          </form>
        </header>
        <div className="content">{children}</div>
      </div>
    </div>
  );
}
