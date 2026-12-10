"use client";

import { useEffect } from "react";

export function ClearDoEntryAlert({ show }: { show: boolean }) {
  useEffect(() => {
    if (!show) return;
    void fetch("/api/delivery/entry-alerts/seen", { method: "POST" });
  }, [show]);
  return null;
}
