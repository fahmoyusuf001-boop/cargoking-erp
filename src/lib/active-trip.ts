/** Soft-deleted trips stay in the database for audit, and drop out of every live listing. */
export const ACTIVE_TRIP = { deletedAt: null } as const;

export function isDeletedTrip(trip: { deletedAt?: Date | string | null } | null | undefined): boolean {
  return Boolean(trip?.deletedAt);
}
