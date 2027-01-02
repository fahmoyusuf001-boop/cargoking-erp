import Link from "next/link";
import { SPARES_LOGO_SRC, SPARES_STORE_NAME } from "@/lib/spares";
import { spareVisibleBadge } from "@/lib/spares-badges";
import {
  canApproveSparePrice,
  canApproveSpares,
  canProposeSparePrice,
  canReceiveSpares,
  canSeeSpareJobCardRequests,
  canRequestSpareDelete,
  canOpenSpareJobCard,
  canSeeSpares,
  canSeeSparesSummary,
  canWorkSpareJobCard,
  canUseSparesAccounts,
  canUseTyresTab,
  type Principal,
} from "@/lib/permissions";
import { spareTabBadges } from "@/server/spares-badges";

export async function SparesNav({ user, title }: { user: Principal; title: string }) {
  const badges = await spareTabBadges(user);
  const links = [
    { href: "/spares", label: "Home", show: canSeeSpares(user) },
    { href: "/spares/summary", label: "Summary", show: canSeeSparesSummary(user) },
    { href: "/spares/receive", label: "Receive", show: canReceiveSpares(user) },
    { href: "/spares/issue", label: "Issue / Sale", show: canReceiveSpares(user) || canSeeSpareJobCardRequests(user) },
    { href: "/spares/jobs", label: "Job cards", show: canWorkSpareJobCard(user) || canOpenSpareJobCard(user) },
    { href: "/tyres", label: "Tyres", show: canUseTyresTab(user) },
    { href: "/spares/sales", label: "Invoices", show: canReceiveSpares(user) || canApproveSpares(user) },
    { href: "/spares/credit", label: "Credit", show: canApproveSpares(user) },
    { href: "/spares/count", label: "Stock count", show: canReceiveSpares(user) },
    { href: "/spares/approvals", label: "Approvals", show: canApproveSpares(user) },
    { href: "/spares/orders", label: "Orders", show: canApproveSpares(user) },
    { href: "/spares/invoice", label: "Supplier invoice", show: canReceiveSpares(user) || canApproveSpares(user) },
    { href: "/spares/parts/new", label: "Add part", show: canProposeSparePrice(user) },
    { href: "/spares/parts/import", label: "Import parts from Excel", show: canProposeSparePrice(user) },
    { href: "/spares/categories", label: "Categories", show: canApproveSparePrice(user) },
    { href: "/spares/records", label: "Records", show: canRequestSpareDelete(user) },
    { href: "/spares/prices", label: "Prices", show: canProposeSparePrice(user) || canApproveSparePrice(user) },
    { href: "/spares/accounts", label: "Accounts", show: canUseSparesAccounts(user) },
    { href: "/spares/reports", label: "Reports", show: canSeeSpares(user) },
    { href: "/spares/repeats", label: "Frequent repeats", show: canSeeSparesSummary(user) },
  ].filter((link) => link.show);
  return (
    <div className="page-head">
      <div className="spares-brand">
        <img className="spares-logo" src={SPARES_LOGO_SRC} alt="AYG AUTO SPARES" />
        <div>
        <p className="label">{SPARES_STORE_NAME}</p>
        <h1>{title}</h1>
        <p>Mazeras spares shop. Balances stay until Accounts records a payment.</p>
        </div>
      </div>
      <nav className="spares-nav">
        {links.map((link) => {
          const count = spareVisibleBadge(badges, link.href);
          return (
            <Link key={link.href} className="btn secondary tiny spares-tab" href={link.href}>
              {link.label}
              {count > 0 ? <span className="spares-tab-badge" aria-label={`${count} waiting`}>{count}</span> : null}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export function SparesFlash({ ok, error }: { ok?: string; error?: string }) {
  return (
    <>
      {ok ? <p className="flash good">{ok}</p> : null}
      {error ? <p className="flash bad">{error}</p> : null}
    </>
  );
}
