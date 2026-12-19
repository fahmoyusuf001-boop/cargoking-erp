"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function RateForm({ rate }: { rate: number }) {
  const router = useRouter();
  const [value, setValue] = useState(String(rate));
  const [message, setMessage] = useState("");
  return (
    <label className="field">
      USD to KSH (owner setting)
      <span className="row">
        <input value={value} onChange={(event) => setValue(event.target.value)} />
        <button
          className="btn tiny"
          type="button"
          onClick={async () => {
            const response = await fetch("/api/accounting/rate", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ usdToKsh: Number(value) }),
            });
            setMessage(response.ok ? "Rate saved" : "Could not save the rate");
            if (response.ok) router.refresh();
          }}
        >
          Save rate
        </button>
        {message ? <span>{message}</span> : null}
      </span>
    </label>
  );
}
