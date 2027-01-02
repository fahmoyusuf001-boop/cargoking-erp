export const CROSS_CHECK_ORIGINALS_REQUIRED = "Either Original Packing List or Original Invoice must be provided. Both cannot be Not provided.";

export function crossCheckFileProvided(value: FormDataEntryValue | null | undefined): boolean {
  return value instanceof File && value.size > 0;
}

/** At least one original document must be uploaded. A Not provided note does not replace the file. */
export function crossCheckOriginalsError(form: FormData): string | null {
  const packing = crossCheckFileProvided(form.get("packingList"));
  const invoice = crossCheckFileProvided(form.get("invoice"));
  if (!packing && !invoice) return CROSS_CHECK_ORIGINALS_REQUIRED;
  return null;
}
