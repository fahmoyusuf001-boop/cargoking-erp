import { redirect } from "next/navigation";
import { isSuperAdmin } from "@/lib/account-guards";
import { getCurrentUser } from "@/lib/session";
import { spareOrderForEdit } from "@/server/spares";
import { SparesNav } from "@/components/spares-nav";
import { SpareOrderEditForm } from "@/components/spare-order-edit-form";

export default async function SpareOrderEditPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ back?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!isSuperAdmin(user)) redirect("/spares");
  const { id } = await params;
  const query = await searchParams;
  const order = await spareOrderForEdit(user, id);
  const back = query.back && query.back.startsWith("/spares") ? query.back : "/spares/orders";
  return (
    <>
      <SparesNav user={user} title="Edit purchase order" />
      <p>{order.status}. Past receipts keep their original cost. A new unit cost applies only to quantities received after this edit.</p>
      <SpareOrderEditForm orderId={order.id} supplier={order.supplier} lines={order.lines} back={back} />
    </>
  );
}
