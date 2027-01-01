"use client";

import { useEffect, useState } from "react";

export function SpareRepeatWatch() {
  const [level, setLevel] = useState<"block" | "warn" | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const form = document.querySelector<HTMLFormElement>("form[data-spare-issue]");
    if (!form) return;
    let timer = 0;
    const check = () => {
      const data = new FormData(form);
      const partId = String(data.get("partId") || "");
      const truckId = String(data.get("truckId") || "");
      const plate = String(data.get("plate") || "");
      if (!partId || (!truckId && !plate.trim())) {
        setLevel(null);
        setMessage("");
        return;
      }
      const query = new URLSearchParams({ partId, truckId, plate });
      fetch(`/api/spares/repeat-check?${query.toString()}`)
        .then((response) => response.json())
        .then((body: { level?: "block" | "warn" | null; message?: string }) => {
          setLevel(body.level || null);
          setMessage(body.message || "");
        })
        .catch(() => {
          setLevel(null);
          setMessage("");
        });
    };
    const onChange = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(check, 200);
    };
    form.addEventListener("change", onChange);
    form.addEventListener("input", onChange);
    return () => {
      window.clearTimeout(timer);
      form.removeEventListener("change", onChange);
      form.removeEventListener("input", onChange);
    };
  }, []);

  if (!level || !message) return null;
  return <p className={level === "block" ? "flash bad" : "spares-repeat-warn"}>{message}</p>;
}
