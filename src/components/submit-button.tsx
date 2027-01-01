"use client";

import { useState, type ButtonHTMLAttributes } from "react";
import { FORM_SAVING_LABEL } from "@/lib/form-submit";

export function useSubmitLock() {
  const [saving, setSaving] = useState(false);
  return {
    saving,
    lock() {
      setSaving(true);
    },
    label(idle: string) {
      return saving ? FORM_SAVING_LABEL : idle;
    },
  };
}

export function SubmitButton({
  children,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...props} className={className} type={props.type || "submit"} data-submit-btn="">
      {children}
    </button>
  );
}

export { FORM_SAVING_LABEL };
