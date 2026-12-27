export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    const { startReminderScheduler } = await import("./server/reminder-scheduler");
    const { importDiskUploads } = await import("./server/stored-files");
    const { backfillDeliveryGateIn, backfillEntryClearanceStations } = await import("./server/office-store");
    const { healBlankConfirmedPortDates } = await import("./server/vessel-arrival");
    const { startDutyHost } = await import("./server/duty-host");
    startDutyHost();
    startReminderScheduler();
    void importDiskUploads().catch((error) => {
      console.warn("Upload import failed.", error instanceof Error ? error.message : error);
    });
    void backfillDeliveryGateIn().catch((error) => {
      console.warn("Delivery gate-in backfill failed.", error instanceof Error ? error.message : error);
    });
    void backfillEntryClearanceStations().catch((error) => {
      console.warn("Entry clearance station backfill failed.", error instanceof Error ? error.message : error);
    });
    void healBlankConfirmedPortDates().catch((error) => {
      console.warn("Port date repair failed.", error instanceof Error ? error.message : error);
    });
  }
}
