/** Sidebar Approvals count. Spares delete requests wait for Super Admin, so only that role adds them. */
export function adminApprovalsBadgeCount(input: {
  superAdmin: boolean;
  pendingAccounts: number;
  tripTruckChanges: number;
  tripDeletes: number;
  underRates: number;
  spareDeletes: number;
}): number {
  return input.pendingAccounts
    + input.tripTruckChanges
    + input.tripDeletes
    + input.underRates
    + (input.superAdmin ? input.spareDeletes : 0);
}
