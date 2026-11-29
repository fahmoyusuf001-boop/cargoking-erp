import { redirect } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import { can, canSeeBl } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const links: { href: string; label: string }[] = [{ href: "/", label: "Dashboard" }];
  if (canSeeBl(user)) links.push({ href: "/month", label: "ETA month" });
  if (can(user, "CLEARING", "view")) links.push({ href: "/clearing", label: "Clearing" });
  if (can(user, "TRANSPORT", "view")) links.push({ href: "/fleet", label: "Fleet" });
  if (can(user, "GUARANTEES", "view")) links.push({ href: "/guarantees", label: "Empties" });
  if (can(user, "ACCOUNTS", "view")) links.push({ href: "/accounts", label: "Accounts" });
  if (can(user, "DOCUMENTS", "view")) links.push({ href: "/documents", label: "Documents" });
  if (can(user, "CLEARING", "edit") || can(user, "TRANSPORT", "edit")) links.push({ href: "/field", label: "Field" });
  if (can(user, "CLEARING", "edit") || can(user, "ACCOUNTS", "edit")) links.push({ href: "/import", label: "Import" });
  if (can(user, "ADMIN", "view")) links.push({ href: "/admin", label: "Admin" });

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
          <form className="search" action="/search" method="get">
            <input name="q" placeholder="Search BL, container, consignee, entry, or Nov 2026" aria-label="Search" />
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
