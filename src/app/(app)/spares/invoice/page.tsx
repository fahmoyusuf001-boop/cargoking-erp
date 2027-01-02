import { redirect } from "next/navigation";
import { canApproveSpares } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { canUploadSpareInvoice } from "@/server/spare-invoice";
import { SparesNav } from "@/components/spares-nav";
import { SpareInvoiceUpload } from "@/components/spare-invoice-upload";

export default async function SpareInvoicePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!canUploadSpareInvoice(user)) redirect("/spares");
  return (
    <>
      <SparesNav user={user} title="Supplier invoice" />
      <p>Upload a supplier invoice as a text PDF, Excel, CSV, or photo. Review the matched and new lines, then Confirm to create any new parts and a draft purchase order. No selling prices are set.</p>
      <SpareInvoiceUpload canConfirm={canApproveSpares(user)} />
    </>
  );
}
