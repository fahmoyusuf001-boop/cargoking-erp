import { redirect } from "next/navigation";
import { NavLink } from "@/components/nav-link";
import { officeLinks } from "@/lib/permissions";
import { roleLabel } from "@/lib/office";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const links = officeLinks(user);
  const search = links.find((link) => link.href !== "/" && link.href !== "/admin")?.href ?? "/";

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <img className="brand-logo" src="/brand/logo.png" alt="CargoKing Express" />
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
          {user.roleKeys.map((key) => roleLabel(key)).join(" · ")}
          <form action="/api/auth/logout" method="post">
            <button className="btn secondary tiny" style={{ marginTop: 8 }} type="submit">
              Sign out
            </button>
          </form>
        </div>
      </aside>
      <div className="main">
        <header className="top">
          <img className="header-mark" src="/brand/mark.png" alt="" />
          <form className="search" action={search} method="get">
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
