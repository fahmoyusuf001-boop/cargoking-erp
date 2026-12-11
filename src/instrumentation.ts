export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.NEXT_PHASE === "phase-production-build") return;
    const { startReminderScheduler } = await import("./server/reminder-scheduler");
    const { importDiskUploads } = await import("./server/stored-files");
    const { backfillDeliveryGateIn } = await import("./server/office-store");
    const { startDutyHost } = await import("./server/duty-host");
    startDutyHost();
    startReminderScheduler();
    await importDiskUploads().catch((error) => {
      console.warn("Upload import failed.", error instanceof Error ? error.message : error);
    });
    await backfillDeliveryGateIn().catch((error) => {
      console.warn("Delivery gate-in backfill failed.", error instanceof Error ? error.message : error);
    });
  }
}
