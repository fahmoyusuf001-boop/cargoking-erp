import { driverPhoneDisplay, driverTelHref } from "@/lib/field-loading";

/** Tap-to-call driver number. A missing number stays a dash. */
export function DriverPhone({ phone }: { phone?: string | null }) {
  const shown = driverPhoneDisplay(phone);
  const href = driverTelHref(shown);
  if (!href) return <span>{shown}</span>;
  return <a href={href}>{shown}</a>;
}
