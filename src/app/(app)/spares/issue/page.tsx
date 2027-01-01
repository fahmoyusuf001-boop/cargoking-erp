import { redirect } from "next/navigation";
import { canReceiveSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { spareLookups } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { SpareRepeatWatch } from "@/components/spare-repeat-watch";
import { SparePartSearch } from "@/components/spare-part-search";

export default async function SparesIssuePage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canReceiveSpares(user)) redirect("/spares");
  const query = await searchParams;
  const lookups = await spareLookups();
  return (
    <>
      <SparesNav user={user} title="Issue / Sale request" />
      <SparesFlash ok={query.ok} error={query.error} />
      <form className="section spares-form" action="/api/spares" method="post" data-spare-issue="">
        <SpareRepeatWatch />
        <input type="hidden" name="action" value="issue" />
        <input type="hidden" name="back" value="/spares/issue" />
        <label className="field">Customer
          <select name="customerId" required>
            <option value="">Choose customer</option>
            {lookups.customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
          </select>
        </label>
        <label className="field">Registered truck
          <select name="truckId">
            <option value="">Outside truck — type the plate</option>
            {lookups.trucks.map((truck) => <option key={truck.id} value={truck.id}>{truck.registration}</option>)}
          </select>
        </label>
        <label className="field">Truck plate
          <input name="plate" placeholder="Required for an outside truck" />
        </label>
        <label className="field">Job card no.
          <input name="jobCardNo" />
        </label>
        <label className="field">Type
          <select name="kind" defaultValue="ISSUE">
            <option value="ISSUE">Issue</option>
            <option value="SALE">Sale</option>
            <option value="RETURN">Return</option>
          </select>
        </label>
        <p className="muted">A sale is approved first. The clerk then chooses CASH, MPESA, or CREDIT on the invoice. The same part to the same truck inside the repeat window is held for a Spares manager or admin.</p>
        <label className="field">Payment for an issue or return
          <select name="payMode" defaultValue="CREDIT">
            <option value="CREDIT">Credit — stays on the customer balance</option>
            <option value="CASH">Cash</option>
            <option value="MPESA">M-PESA</option>
          </select>
        </label>
        <SparePartSearch pickPart requirePrice />
        <label className="field">Part
          <select name="partId" required>
            <option value="">Choose part</option>
            {lookups.parts.map((part) => (
              <option key={part.id} value={part.id} disabled={!part.hasApprovedPrice}>
                {part.name} · {part.code} · {part.qty} {part.unit}{part.hasApprovedPrice ? "" : " · No price yet"}
              </option>
            ))}
          </select>
        </label>
        <label className="field">Quantity
          <input name="qty" inputMode="numeric" required />
        </label>
        <button className="btn spares-big" type="submit">Send for approval</button>
      </form>
      <form className="section spares-form" action="/api/spares" method="post">
        <input type="hidden" name="action" value="customer" />
        <input type="hidden" name="back" value="/spares/issue" />
        <label className="field">New customer
          <input name="name" required />
        </label>
        <button className="btn secondary" type="submit">Add customer</button>
      </form>
    </>
  );
}
