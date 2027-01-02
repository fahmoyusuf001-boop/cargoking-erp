"use client";

import { useEffect } from "react";

export function SpareJobDraftClear() {
  useEffect(() => {
    sessionStorage.removeItem("spare-job-open");
  }, []);
  return null;
}
