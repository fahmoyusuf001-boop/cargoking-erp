"use client";

import { useEffect, useState } from "react";

export function HsHint({ desc, hs, dutyPct, onUse }: { desc: string; hs: string; dutyPct: number | null; onUse?: (hs: string, dutyPct: number | null) => void }) {
  const [text, setText] = useState("");
  const [suggested, setSuggested] = useState("");
  const [duty, setDuty] = useState<number | null>(null);
  useEffect(() => {
    const description = desc.trim();
    const code = hs.replace(/\D/g, "");
    if (description.length < 4 || code.length < 4) {
      setText("");
      return;
    }
    const handle = setTimeout(() => {
      const params = new URLSearchParams({ desc: description, hs: code });
      if (dutyPct != null) params.set("duty", String(dutyPct));
      fetch(`/api/customs/hs-check?${params.toString()}`)
        .then((response) => response.json())
        .then((body: { text?: string; hs?: string; duty?: number | null }) => {
          setText(body.text || "");
          setSuggested(body.hs || "");
          setDuty(body.duty ?? null);
        })
        .catch(() => setText(""));
    }, 400);
    return () => clearTimeout(handle);
  }, [desc, hs, dutyPct]);
  if (!text) return null;
  return (
    <p className="warn">
      <span className="pill amber">{text}</span>
      {onUse && suggested ? <button className="btn secondary tiny" type="button" onClick={() => onUse(suggested, duty)}>Use suggested</button> : null}
    </p>
  );
}
