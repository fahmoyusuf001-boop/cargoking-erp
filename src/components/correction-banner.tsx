import Link from "next/link";
import { canRequestChargeCorrection } from "@/lib/charge-correction";
import { getCurrentUser } from "@/lib/session";
import { countPendingChargeCorrections } from "@/server/charge-correction";

export async function CorrectionBanner() {
  const user = await getCurrentUser();
  if (!user || !canRequestChargeCorrection(user)) return null;
  const count = await countPendingChargeCorrections();
  if (!count) return null;
  return (
    <p className="flash">
      <Link href="/accounting/corrections">{count} charge correction{count === 1 ? "" : "s"} waiting for Admin</Link>
    </p>
  );
}
