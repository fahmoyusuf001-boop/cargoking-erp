import { redirect } from "next/navigation";
import { after } from "next/server";
import { headers } from "next/headers";
import { MobileMenu } from "@/components/mobile-menu";
import { NavLink } from "@/components/nav-link";
import { isSuperAdmin } from "@/lib/account-guards";
import { ModuleSearch } from "@/components/module-search";
import { can, canConfirmFieldLoading, canDecideGateTruckChange, fuelOnlyPathAllowed, isAdmin, isFuelOnlyUser, isSparesOnlyUser, officeLinks, seesDoEntryAlert, sparesOnlyPathAllowed } from "@/lib/permissions";
import { roleLabel } from "@/lib/office";
import { SESSION_EXPIRED_PATH, readSession } from "@/lib/session";
import { countPendingFieldLoading, countPendingGateTruckChanges } from "@/server/field-loading";
import { countPendingTripTruckChanges } from "@/server/trip-truck-change";
import { countPendingTripDeletes } from "@/server/trip-delete";
import { countPendingTransportRateOverrides } from "@/server/transport-rates";
import { countPendingChargeCorrections } from "@/server/charge-correction";
import { countPendingDeleteRequests, countUnseenDoEntryAlerts } from "@/server/flow-store";
import { countPendingSpareDeletes } from "@/server/spares-delete";
import { adminApprovalsBadgeCount } from "@/lib/approvals-badge";
import { countPendingAccounts, countPendingClientRequests } from "@/lib/users";
import { isClientUser } from "@/lib/client-portal";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const started = Date.now();
  const path = (await headers()).get("x-ck-path") || "";
  after(() => {
    const ms = Date.now() - started;
    if (ms >= 1000) console.info(`slow request ${ms}ms ${path}`);
  });
  const session = await readSession();
  if (session.status === "expired") redirect(SESSION_EXPIRED_PATH);
  if (session.status !== "ok") redirect("/login");
  const user = session.user;
  if (isClientUser(user) && path && !path.startsWith("/client")) redirect("/client");
  if (isFuelOnlyUser(user) && path && !fuelOnlyPathAllowed(path)) redirect("/transport/fuel");
  if (isSparesOnlyUser(user) && path && !sparesOnlyPathAllowed(path)) redirect("/spares");
  const [pendingAccounts, pendingClients, deleteRequests, doAlerts, fieldWaiting, corrections, truckChanges, tripTruckChanges, tripDeletes, underRates, spareDeletes] = await Promise.all([
    isAdmin(user) ? countPendingAccounts() : Promise.resolve(0),
    isAdmin(user) ? countPendingClientRequests() : Promise.resolve(0),
    isSuperAdmin(user) ? countPendingDeleteRequests() : Promise.resolve(0),
    seesDoEntryAlert(user) ? countUnseenDoEntryAlerts(user) : Promise.resolve(0),
    canConfirmFieldLoading(user) ? countPendingFieldLoading() : Promise.resolve(0),
    can(user, "ACCOUNTS", "view") || isAdmin(user) || isSuperAdmin(user) ? countPendingChargeCorrections() : Promise.resolve(0),
    canDecideGateTruckChange(user) ? countPendingGateTruckChanges() : Promise.resolve(0),
    isAdmin(user) ? countPendingTripTruckChanges() : Promise.resolve(0),
    isAdmin(user) ? countPendingTripDeletes() : Promise.resolve(0),
    isAdmin(user) ? countPendingTransportRateOverrides() : Promise.resolve(0),
    isSuperAdmin(user) ? countPendingSpareDeletes() : Promise.resolve(0),
  ]);
  const links = officeLinks(user).map((link) => {
    if (link.href === "/admin/approvals") {
      return {
        ...link,
        count: adminApprovalsBadgeCount({
          superAdmin: isSuperAdmin(user),
          pendingAccounts,
          tripTruckChanges,
          tripDeletes,
          underRates,
          spareDeletes,
        }),
      };
    }
    if (link.href === "/admin/client-portal") return { ...link, count: pendingClients };
    if (link.href === "/accounting") return { ...link, count: corrections };
    if (link.href === "/admin/deleted") return { ...link, count: deleteRequests };
    if (link.href === "/delivery" && doAlerts > 0) return { ...link, count: doAlerts };
    if (link.href === "/field-loading" && canConfirmFieldLoading(user)) return { ...link, count: fieldWaiting + truckChanges };
    return link;
  });
  return (
    <div className="shell">
      <aside className="side" id="app-nav">
        <div className="brand">
          <img className="brand-logo" src="/brand/logo.png" alt="CargoKing Express" />
        </div>
        <nav className="nav">
          {links.map((link) => (
            <span key={link.href} className="nav-item">
            {link.heading ? <span className="nav-heading">{link.heading}</span> : null}
            <NavLink href={link.href} exact={link.exact}>
              <span className="nav-label">{link.icon ? <img className="nav-logo" src={link.icon} alt="" /> : null}{link.label}</span>
              {typeof link.count === "number" ? (
                <span className={link.count > 0 ? "count alert" : "count"}>{link.count}</span>
              ) : null}
            </NavLink>
            </span>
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
          <MobileMenu />
          <img className="header-mark" src="/brand/mark.png" alt="" />
          {isClientUser(user) || isFuelOnlyUser(user) ? null : <ModuleSearch home={isAdmin(user) || isSuperAdmin(user) ? "/search" : can(user, "DELIVERY", "view") ? "/delivery" : can(user, "CLEARING", "edit") ? "/updates" : can(user, "ACCOUNTS", "view") ? "/accounting" : can(user, "EMPTY", "view") ? "/empty" : can(user, "TRANSPORT", "view") ? "/transport" : "/"} />}
        </header>
        <div className="content">{children}</div>
      </div>
    </div>
  );
}
