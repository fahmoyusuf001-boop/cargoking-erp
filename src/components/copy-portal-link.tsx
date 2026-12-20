"use client";

import { useState } from "react";

export function CopyPortalLink() {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn secondary"
      type="button"
      onClick={async () => {
        const link = `${window.location.origin}/client-signup`;
        await navigator.clipboard.writeText(link);
        setCopied(true);
      }}
    >
      {copied ? "Client portal link copied" : "Copy Client Portal Link"}
    </button>
  );
}
