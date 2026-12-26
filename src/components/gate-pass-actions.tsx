import { DocLink } from "@/components/file-link";
import { gatePassFileName, gatePassHref } from "@/lib/field-loading";

/** Print opens the viewer. Download saves the PDF so it can be attached on WhatsApp. Neither changes loading status. */
export function GatePassActions({ id, reference }: { id: string; reference: string }) {
  const name = gatePassFileName(reference);
  return (
    <p className="row">
      <DocLink className="btn secondary" href={gatePassHref(id)} name={name}>Print</DocLink>
      <a className="btn" href={gatePassHref(id, true)} download={name}>Download PDF</a>
    </p>
  );
}
