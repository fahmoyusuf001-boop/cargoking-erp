import { redirect } from "next/navigation";
import { canUseSparesAccounts } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { listOverdueSpareInvoices, sparesAccounts } from "@/server/spares";
import { SparesFlash, SparesNav } from "@/components/spares-nav";
import { DocLink } from "@/components/file-link";

export default async function SparesAccountsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canUseSparesAccounts(user)) redirect("/spares");
  const query = await searchParams;
  const board = await sparesAccounts(user);
  const overdue = await listOverdueSpareInvoices(user);
  return (
    <>
      <SparesNav user={user} title="Accounts balances" />
      <SparesFlash ok={query.ok} error={query.error} />
      <div className="grid stats">
        <div className="stat"><span>Cash today</span><b>{board.cashToday.toLocaleString("en-KE")}</b></div>
        <div className="stat"><span>M-PESA today</span><b>{board.mpesaToday.toLocaleString("en-KE")}</b></div>
      </div>
      <section className="section">
        <h2>Overdue credit invoices</h2>
        {overdue.length === 0 ? <p className="muted">None overdue.</p> : null}
        {overdue.map((row) => (
          <p key={row.id} className="spares-overdue">{row.invoiceNo} · {row.customer} · {row.plate} · due {row.dueDate?.toISOString().slice(0, 10)} · KES {row.balanceKes.toLocaleString("en-KE")}</p>
        ))}
      </section>
      <section className="section">
        <h2>Customer balances</h2>
        {board.customers.map((customer) => (
          <p key={customer.id}>{customer.name} · KES {customer.balanceKes.toLocaleString("en-KE")} · <DocLink href={`/api/spares/statement?customerId=${customer.id}`} name={`${customer.name} statement.pdf`}>Statement PDF</DocLink></p>
        ))}
      </section>
      <section className="section">
        <h2>Supplier balances owed</h2>
        {board.suppliers.map((supplier) => <p key={supplier.id}>{supplier.name} · KES {supplier.balanceKes.toLocaleString("en-KE")}</p>)}
      </section>
      <section className="section">
        <h2>Supplier invoices</h2>
        {board.receipts.map((receipt) => (
          <p key={receipt.id}>{receipt.invoiceNumber} · {receipt.supplier} · KES {receipt.amountKes.toLocaleString("en-KE")}
            {receipt.hasPhoto ? <> · <a href={`/api/spares/invoice?id=${receipt.id}`}>Invoice photo</a></> : null}
          </p>
        ))}
      </section>
      <form className="section spares-form" action="/api/spares" method="post">
        <input type="hidden" name="action" value="pay" />
        <input type="hidden" name="back" value="/spares/accounts" />
        <label className="field">Customer payment
          <select name="customerId">
            <option value="">None</option>
            {board.customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
          </select>
        </label>
        <label className="field">Supplier payment
          <select name="supplierId">
            <option value="">None</option>
            {board.suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
          </select>
        </label>
        <label className="field">Amount
          <input name="amountKes" required />
        </label>
        <label className="field">Method
          <select name="method" defaultValue="CASH">
            <option value="CASH">Cash</option>
            <option value="MPESA">M-PESA</option>
            <option value="BANK">Bank</option>
          </select>
        </label>
        <label className="field">Reference
          <input name="reference" />
        </label>
        <button className="btn" type="submit">Record payment</button>
      </form>
    </>
  );
}
