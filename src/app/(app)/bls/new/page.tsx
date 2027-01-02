import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { referenceData } from "@/server/queries";

export default async function NewBlPage() {
  const user = (await getCurrentUser())!;
  if (!can(user, "CLEARING", "edit")) redirect("/");
  const refs = await referenceData();
  return (
    <section className="section">
      <p><Link className="btn secondary" href="/updates">Back</Link></p>
      <h1>Open a BL</h1>
      <p className="muted">The BL number is the file. It cannot be duplicated.</p>
      <form className="form-grid" action="/api/forms" method="post" style={{ marginTop: 12 }}>
        <input type="hidden" name="_action" value="create-bl" />
        <label className="field">BL number<input name="blNumber" required /></label>
        <label className="field">Cargo
          <select name="cargoType"><option value="CONTAINERISED">Containerised</option><option value="LOOSE">Loose</option><option value="MIXED">Mixed</option></select>
        </label>
        <label className="field">Client
          <select name="clientId"><option value="">New client…</option>{refs.clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select>
        </label>
        <label className="field">New client name<input name="newClient" /></label>
        <label className="field">Client KRA PIN<input name="clientKraPin" /></label>
        <label className="field">Consignee
          <select name="consigneeId"><option value="">New consignee…</option>{refs.consignees.map((consignee) => <option key={consignee.id} value={consignee.id}>{consignee.name}</option>)}</select>
        </label>
        <label className="field">New consignee<input name="newConsignee" /></label>
        <label className="field">ETA<input type="date" name="eta" /></label>
        <label className="field">Goods<input name="goodsDescription" /></label>
        <label className="field">Shipping line
          <select name="shippingLineId"><option value="">—</option>{refs.lines.map((line) => <option key={line.id} value={line.id}>{line.name}</option>)}</select>
        </label>
        <label className="field">CFS / port<input name="cfsOrPort" /></label>
        <button className="btn" type="submit">Create BL</button>
      </form>
    </section>
  );
}
